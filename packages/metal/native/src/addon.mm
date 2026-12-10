// @cuda-typescript/metal native addon: a flat, handle-based surface over Metal (ADR 0004).
// All object-oriented design lives in TypeScript (src/); the JS-facing shape of every
// function here is the `MetalNative` interface in src/native/metal-native-api.ts.
//
// Rules (spike S2, ADR 0009):
// - every entry point runs inside Guarded(): @autoreleasepool plus NSException conversion;
// - no C++ exception is thrown (NAPI_DISABLE_CPP_EXCEPTIONS); errors are pending JS
//   exceptions that carry `api`, `code` and, for NSError, `domain`;
// - init() pins this image with RTLD_NODELETE, because Metal keeps our completion blocks
//   after Node unloads an addon whose last environment ended;
// - completed handlers are added before commit and only post a plain record through the
//   guarded CompletionChannel.
#import <Foundation/Foundation.h>
#import <Metal/Metal.h>
#include <dlfcn.h>
#include <napi.h>

#include <cmath>
#include <cstdio>
#include <memory>
#include <new>
#include <string>
#include <vector>

#include "completion_channel.h"
#include "compile_worker.h"
#include "handle_table.h"
#include "native_error.h"

namespace metal_addon {
namespace {

// Metal's buffer argument table has 31 entries; setBytes is meant for at most 4 KiB.
constexpr uint32_t kMaxKernelArguments = 31;
constexpr size_t kMaxInlineBytes = 4096;

// Whether `number` is an integer in [min, max] (finite, no fraction).
bool IsIntegerIn(double number, double min, double max) {
  return std::isfinite(number) && std::floor(number) == number && number >= min && number <= max;
}

// Whether `value` is a handle: an integer in [1, UINT32_MAX], as Args::Handle requires.
bool IsHandle(Napi::Value value) {
  return value.IsNumber() && IsIntegerIn(value.As<Napi::Number>().DoubleValue(), 1, UINT32_MAX);
}

// Reads and type-checks JS arguments. The first mismatch throws a JS error; later
// reads return defaults, and the caller returns once it sees !Ok().
class Args {
 public:
  Args(const Napi::CallbackInfo& info, const char* api) : info_(info), api_(api) {}

  bool Ok() const { return ok_; }

  double Integer(size_t index, double min, double max) {
    Napi::Value value = info_[index];
    if (!value.IsNumber()) return Fail(index, "a number"), 0;
    double number = value.As<Napi::Number>().DoubleValue();
    if (!IsIntegerIn(number, min, max)) return Fail(index, "an integer in range"), 0;
    return number;
  }

  uint32_t Handle(size_t index) { return static_cast<uint32_t>(Integer(index, 1, UINT32_MAX)); }

  bool Boolean(size_t index) {
    Napi::Value value = info_[index];
    if (!value.IsBoolean()) return Fail(index, "a boolean"), false;
    return value.As<Napi::Boolean>().Value();
  }

  std::string String(size_t index) {
    Napi::Value value = info_[index];
    if (!value.IsString()) return Fail(index, "a string"), std::string();
    return value.As<Napi::String>().Utf8Value();
  }

  Napi::Uint8Array Bytes(size_t index) {
    Napi::Value value = info_[index];
    if (!IsUint8Array(value)) return Fail(index, "a Uint8Array"), Napi::Uint8Array();
    return value.As<Napi::Uint8Array>();
  }

  Napi::Array Array(size_t index) {
    Napi::Value value = info_[index];
    if (!value.IsArray()) return Fail(index, "an array"), Napi::Array();
    return value.As<Napi::Array>();
  }

  Napi::Function Function(size_t index) {
    Napi::Value value = info_[index];
    if (!value.IsFunction()) return Fail(index, "a function"), Napi::Function();
    return value.As<Napi::Function>();
  }

  static bool IsUint8Array(Napi::Value value) {
    return value.IsTypedArray() &&
           value.As<Napi::TypedArray>().TypedArrayType() == napi_uint8_array;
  }

  void Fail(size_t index, const char* expected) {
    if (!ok_) return;
    ok_ = false;
    ThrowError(info_.Env(), api_, kInvalidArgument,
               "argument " + std::to_string(index) + " must be " + expected);
  }

 private:
  const Napi::CallbackInfo& info_;
  const char* api_;
  bool ok_ = true;
};

void PinImage() {
  // Never dlclose'd: the image stays mapped for the life of the process.
  Dl_info info;
  if (dladdr(reinterpret_cast<const void*>(&PinImage), &info) != 0 && info.dli_fname != nullptr) {
    dlopen(info.dli_fname, RTLD_LAZY | RTLD_NODELETE);
  }
}

bool IsPinned() {
  Dl_info info;
  if (dladdr(reinterpret_cast<const void*>(&PinImage), &info) == 0 || info.dli_fname == nullptr) {
    return false;
  }
  // RTLD_NOLOAD succeeds only if the image is loaded; it adds a reference we drop again.
  void* handle = dlopen(info.dli_fname, RTLD_LAZY | RTLD_NOLOAD | RTLD_NODELETE);
  if (handle == nullptr) return false;
  dlclose(handle);
  return true;
}

void CopyUtf8(char* destination, size_t size, NSString* text) {
  const char* utf8 = text.UTF8String;
  snprintf(destination, size, "%s", utf8 != nullptr ? utf8 : "");
}

class MetalAddon : public Napi::Addon<MetalAddon> {
 public:
  MetalAddon(Napi::Env, Napi::Object exports) {
    DefineAddon(exports, {
                             InstanceMethod("init", &MetalAddon::Initialize),
                             InstanceMethod("setKeepAlive", &MetalAddon::SetKeepAlive),
                             InstanceMethod("deviceCount", &MetalAddon::DeviceCount),
                             InstanceMethod("openDevice", &MetalAddon::OpenDevice),
                             InstanceMethod("deviceName", &MetalAddon::DeviceName),
                             InstanceMethod("deviceLimits", &MetalAddon::DeviceLimits),
                             InstanceMethod("newCommandQueue", &MetalAddon::NewCommandQueue),
                             InstanceMethod("newBuffer", &MetalAddon::NewBuffer),
                             InstanceMethod("bufferWrite", &MetalAddon::BufferWrite),
                             InstanceMethod("bufferRead", &MetalAddon::BufferRead),
                             InstanceMethod("compilePipeline", &MetalAddon::CompilePipeline),
                             InstanceMethod("dispatch", &MetalAddon::Dispatch),
                             InstanceMethod("release", &MetalAddon::Release),
                             InstanceMethod("liveHandleCount", &MetalAddon::LiveHandleCount),
                         });
  }

 private:
  // init(onComplete): pins the image and starts the completion channel. Once per environment.
  Napi::Value Initialize(const Napi::CallbackInfo& info) {
    return Guarded(info, "init", [&]() -> Napi::Value {
      Napi::Env env = info.Env();
      Args args(info, "init");
      Napi::Function onComplete = args.Function(0);
      if (!args.Ok()) return env.Undefined();
      if (channel_ != nullptr) {
        return ThrowError(env, "init", kInvalidArgument, "already initialized in this environment");
      }
      PinImage();
      if (!IsPinned()) {
        return ThrowError(env, "dlopen", kNilResult, "could not pin the addon image (RTLD_NODELETE)");
      }
      auto channel = std::make_shared<CompletionChannel>();
      if (CompletionChannel::Start(env, onComplete, channel) != napi_ok) return env.Undefined();
      channel_ = channel;
      return env.Undefined();
    });
  }

  // setKeepAlive(keepAlive): refs (true) or unrefs (false) the completion channel.
  Napi::Value SetKeepAlive(const Napi::CallbackInfo& info) {
    return Guarded(info, "setKeepAlive", [&]() -> Napi::Value {
      Napi::Env env = info.Env();
      Args args(info, "setKeepAlive");
      bool keepAlive = args.Boolean(0);
      if (!args.Ok()) return env.Undefined();
      if (channel_ == nullptr) return ThrowError(env, "setKeepAlive", kNotInitialized, "call init() first");
      channel_->SetKeepAlive(env, keepAlive);
      return env.Undefined();
    });
  }

  Napi::Value DeviceCount(const Napi::CallbackInfo& info) {
    return Guarded(info, "MTLCopyAllDevices", [&]() -> Napi::Value {
      NSArray<id<MTLDevice>>* devices = MTLCopyAllDevices();
      return Napi::Number::New(info.Env(), static_cast<double>(devices.count));
    });
  }

  // openDevice(ordinal) -> device handle.
  Napi::Value OpenDevice(const Napi::CallbackInfo& info) {
    return Guarded(info, "MTLCopyAllDevices", [&]() -> Napi::Value {
      Napi::Env env = info.Env();
      Args args(info, "MTLCopyAllDevices");
      double ordinal = args.Integer(0, 0, UINT32_MAX);
      if (!args.Ok()) return env.Undefined();
      NSArray<id<MTLDevice>>* devices = MTLCopyAllDevices();
      if (ordinal >= devices.count) {
        return ThrowError(env, "MTLCopyAllDevices", kOutOfRange,
                          "no device with ordinal " + std::to_string(static_cast<uint32_t>(ordinal)));
      }
      id<MTLDevice> device = devices[static_cast<NSUInteger>(ordinal)];
      return Napi::Number::New(env, handles_.Put(HandleKind::Device, device));
    });
  }

  Napi::Value DeviceName(const Napi::CallbackInfo& info) {
    return Guarded(info, "MTLDevice.name", [&]() -> Napi::Value {
      Napi::Env env = info.Env();
      Args args(info, "MTLDevice.name");
      uint32_t handle = args.Handle(0);
      if (!args.Ok()) return env.Undefined();
      id<MTLDevice> device = Lookup(env, "MTLDevice.name", handle, HandleKind::Device);
      if (device == nil) return env.Undefined();
      const char* name = device.name.UTF8String;
      return Napi::String::New(env, name != nullptr ? name : "");
    });
  }

  // deviceLimits(device) -> { maxThreadsPerThreadgroup: [x, y, z], maxThreadgroupMemoryLength }.
  Napi::Value DeviceLimits(const Napi::CallbackInfo& info) {
    constexpr const char* kApi = "MTLDevice.maxThreadsPerThreadgroup";
    return Guarded(info, kApi, [&]() -> Napi::Value {
      Napi::Env env = info.Env();
      Args args(info, kApi);
      uint32_t handle = args.Handle(0);
      if (!args.Ok()) return env.Undefined();
      id<MTLDevice> device = Lookup(env, kApi, handle, HandleKind::Device);
      if (device == nil) return env.Undefined();
      MTLSize perGroup = device.maxThreadsPerThreadgroup;
      Napi::Array dims = Napi::Array::New(env, 3);
      dims.Set(0u, Napi::Number::New(env, static_cast<double>(perGroup.width)));
      dims.Set(1u, Napi::Number::New(env, static_cast<double>(perGroup.height)));
      dims.Set(2u, Napi::Number::New(env, static_cast<double>(perGroup.depth)));
      Napi::Object limits = Napi::Object::New(env);
      limits.Set("maxThreadsPerThreadgroup", dims);
      limits.Set("maxThreadgroupMemoryLength",
                 Napi::Number::New(env, static_cast<double>(device.maxThreadgroupMemoryLength)));
      return limits;
    });
  }

  // newCommandQueue(device, maxCommandBufferCount) -> queue handle. The explicit size is
  // what JS back-pressure counts against, so commandBuffer never blocks (S2 Q2).
  Napi::Value NewCommandQueue(const Napi::CallbackInfo& info) {
    constexpr const char* kApi = "newCommandQueueWithMaxCommandBufferCount:";
    return Guarded(info, kApi, [&]() -> Napi::Value {
      Napi::Env env = info.Env();
      Args args(info, kApi);
      uint32_t deviceHandle = args.Handle(0);
      double maxCount = args.Integer(1, 1, 4096);
      if (!args.Ok()) return env.Undefined();
      id<MTLDevice> device = Lookup(env, kApi, deviceHandle, HandleKind::Device);
      if (device == nil) return env.Undefined();
      id<MTLCommandQueue> queue =
          [device newCommandQueueWithMaxCommandBufferCount:static_cast<NSUInteger>(maxCount)];
      if (queue == nil) return ThrowError(env, kApi, kNilResult, "returned nil");
      return Napi::Number::New(env, handles_.Put(HandleKind::CommandQueue, queue));
    });
  }

  // newBuffer(device, byteLength) -> buffer handle (MTLResourceStorageModeShared).
  Napi::Value NewBuffer(const Napi::CallbackInfo& info) {
    constexpr const char* kApi = "newBufferWithLength:options:";
    return Guarded(info, kApi, [&]() -> Napi::Value {
      Napi::Env env = info.Env();
      Args args(info, kApi);
      uint32_t deviceHandle = args.Handle(0);
      double byteLength = args.Integer(1, 1, 9007199254740991.0);
      if (!args.Ok()) return env.Undefined();
      id<MTLDevice> device = Lookup(env, kApi, deviceHandle, HandleKind::Device);
      if (device == nil) return env.Undefined();
      if (byteLength > static_cast<double>(device.maxBufferLength)) {
        return ThrowError(env, kApi, kOutOfRange,
                          "byteLength exceeds the device's maxBufferLength (" +
                              std::to_string(device.maxBufferLength) + ")");
      }
      id<MTLBuffer> buffer = [device newBufferWithLength:static_cast<NSUInteger>(byteLength)
                                                 options:MTLResourceStorageModeShared];
      if (buffer == nil) return ThrowError(env, kApi, kNilResult, "returned nil (out of memory?)");
      return Napi::Number::New(env, handles_.Put(HandleKind::Buffer, buffer));
    });
  }

  // bufferWrite(buffer, byteOffset, src): copies src into contents at byteOffset.
  Napi::Value BufferWrite(const Napi::CallbackInfo& info) {
    return Copy(info, "MTLBuffer.contents (write)", /* toBuffer */ true);
  }

  // bufferRead(buffer, byteOffset, dst): copies contents at byteOffset into dst.
  Napi::Value BufferRead(const Napi::CallbackInfo& info) {
    return Copy(info, "MTLBuffer.contents (read)", /* toBuffer */ false);
  }

  Napi::Value Copy(const Napi::CallbackInfo& info, const char* api, bool toBuffer) {
    return Guarded(info, api, [&]() -> Napi::Value {
      Napi::Env env = info.Env();
      Args args(info, api);
      uint32_t handle = args.Handle(0);
      double byteOffset = args.Integer(1, 0, 9007199254740991.0);
      Napi::Uint8Array bytes = args.Bytes(2);
      if (!args.Ok()) return env.Undefined();
      id<MTLBuffer> buffer = Lookup(env, api, handle, HandleKind::Buffer);
      if (buffer == nil) return env.Undefined();
      size_t length = bytes.ByteLength();
      if (byteOffset > buffer.length || length > buffer.length - static_cast<NSUInteger>(byteOffset)) {
        return ThrowError(env, api, kOutOfRange, "copy range exceeds the buffer length");
      }
      uint8_t* contents = static_cast<uint8_t*>(buffer.contents) + static_cast<size_t>(byteOffset);
      if (length > 0) {
        if (toBuffer) {
          memcpy(contents, bytes.Data(), length);
        } else {
          memcpy(bytes.Data(), contents, length);
        }
      }
      return env.Undefined();
    });
  }

  // compilePipeline(device, source, entryPoint) -> Promise<{ handle, maxTotalThreadsPerThreadgroup,
  // threadExecutionWidth }>. Compiles on a libuv worker so the event loop never blocks.
  Napi::Value CompilePipeline(const Napi::CallbackInfo& info) {
    constexpr const char* kApi = "compilePipeline";
    return Guarded(info, kApi, [&]() -> Napi::Value {
      Napi::Env env = info.Env();
      Args args(info, kApi);
      uint32_t deviceHandle = args.Handle(0);
      std::string source = args.String(1);
      std::string entryPoint = args.String(2);
      if (!args.Ok()) return env.Undefined();
      id<MTLDevice> device = Lookup(env, kApi, deviceHandle, HandleKind::Device);
      if (device == nil) return env.Undefined();
      auto* worker = new CompileWorker(
          env, device, std::move(source), std::move(entryPoint),
          [this](id<MTLComputePipelineState> pipeline) {
            return handles_.Put(HandleKind::Pipeline, pipeline);
          });
      Napi::Promise promise = worker->Promise();
      worker->Queue();  // the worker deletes itself when done
      return promise;
    });
  }

  // dispatch(queue, pipeline, args, grid, block, sharedMemoryBytes, id): encodes one
  // dispatchThreadgroups in a new command buffer and commits it. `args` holds buffer
  // handles (setBuffer) and Uint8Arrays (setBytes) in kernel-parameter order. The
  // completion record carries `id`.
  Napi::Value Dispatch(const Napi::CallbackInfo& info) {
    constexpr const char* kApi = "dispatchThreadgroups:threadsPerThreadgroup:";
    return Guarded(info, kApi, [&]() -> Napi::Value {
      Napi::Env env = info.Env();
      Args args(info, kApi);
      uint32_t queueHandle = args.Handle(0);
      uint32_t pipelineHandle = args.Handle(1);
      Napi::Array kernelArgs = args.Array(2);
      Napi::Array grid = args.Array(3);
      Napi::Array block = args.Array(4);
      double sharedMemoryBytes = args.Integer(5, 0, UINT32_MAX);
      double submissionId = args.Integer(6, 0, 9007199254740991.0);
      if (!args.Ok()) return env.Undefined();
      if (channel_ == nullptr) return ThrowError(env, kApi, kNotInitialized, "call init() first");

      id<MTLCommandQueue> queue = Lookup(env, kApi, queueHandle, HandleKind::CommandQueue);
      if (queue == nil) return env.Undefined();
      id<MTLComputePipelineState> pipeline = Lookup(env, kApi, pipelineHandle, HandleKind::Pipeline);
      if (pipeline == nil) return env.Undefined();

      MTLSize gridSize;
      MTLSize blockSize;
      if (!ReadSize(env, kApi, grid, "grid", &gridSize)) return env.Undefined();
      if (!ReadSize(env, kApi, block, "block", &blockSize)) return env.Undefined();
      // Exceeding these limits is undefined behavior in Metal; refuse instead. Each
      // dimension is checked first: the device limit (1024 on Apple GPUs) keeps the
      // product below 2^32, where three 32-bit dimensions could wrap a 64-bit product.
      MTLSize maxBlock = queue.device.maxThreadsPerThreadgroup;
      const NSUInteger blockDims[3] = {blockSize.width, blockSize.height, blockSize.depth};
      const NSUInteger maxDims[3] = {maxBlock.width, maxBlock.height, maxBlock.depth};
      for (int axis = 0; axis < 3; axis++) {
        if (blockDims[axis] > maxDims[axis]) {
          return ThrowError(env, kApi, kOutOfRange,
                            "block[" + std::to_string(axis) +
                                "] exceeds the device's maxThreadsPerThreadgroup (" +
                                std::to_string(maxDims[axis]) + ")");
        }
      }
      if (blockSize.width * blockSize.height * blockSize.depth > pipeline.maxTotalThreadsPerThreadgroup) {
        return ThrowError(env, kApi, kOutOfRange,
                          "block exceeds the pipeline's maxTotalThreadsPerThreadgroup (" +
                              std::to_string(pipeline.maxTotalThreadsPerThreadgroup) + ")");
      }
      if (sharedMemoryBytes > queue.device.maxThreadgroupMemoryLength) {
        return ThrowError(env, kApi, kOutOfRange,
                          "sharedMemoryBytes exceeds the device's maxThreadgroupMemoryLength (" +
                              std::to_string(queue.device.maxThreadgroupMemoryLength) + ")");
      }

      // Resolve every argument before creating the command buffer, so a bad handle
      // leaves nothing half-encoded.
      uint32_t count = kernelArgs.Length();
      if (count > kMaxKernelArguments) {
        return ThrowError(env, kApi, kOutOfRange, "more than 31 kernel arguments");
      }
      std::vector<id<MTLBuffer>> buffers(count, nil);
      std::vector<Napi::Uint8Array> inlineBytes(count);
      for (uint32_t i = 0; i < count; i++) {
        Napi::Value value = kernelArgs.Get(i);
        if (Args::IsUint8Array(value)) {
          inlineBytes[i] = value.As<Napi::Uint8Array>();
          if (inlineBytes[i].ByteLength() == 0 || inlineBytes[i].ByteLength() > kMaxInlineBytes) {
            return ThrowError(env, kApi, kOutOfRange,
                              "inline argument " + std::to_string(i) + " must be 1 to 4096 bytes");
          }
          continue;
        }
        // Integer-checked like Args::Handle: Uint32Value() would truncate 1.5 to 1 and
        // wrap -1 to a valid-looking handle.
        if (!IsHandle(value)) {
          return ThrowError(env, kApi, kInvalidArgument,
                            "argument " + std::to_string(i) +
                                " must be a buffer handle (an integer from 1 to 2^32 - 1) or a Uint8Array");
        }
        buffers[i] = Lookup(env, kApi, value.As<Napi::Number>().Uint32Value(), HandleKind::Buffer);
        if (buffers[i] == nil) return env.Undefined();
      }

      // The completion record is allocated here, before anything is encoded, so the
      // completed handler never allocates: running out of memory fails this call
      // instead of losing a completion. A lost completion would leave its wait pending
      // forever, because nothing times waits out before WBS 2.9.
      std::unique_ptr<CompletionRecord> pendingRecord(new (std::nothrow) CompletionRecord());
      if (pendingRecord == nullptr) return ThrowError(env, kApi, kNilResult, "out of memory for the completion record");
      pendingRecord->id = submissionId;

      // Retained references (the default): the command buffer keeps every encoded
      // buffer and the pipeline alive until it completes, so JS may release handles early.
      id<MTLCommandBuffer> commandBuffer = [queue commandBuffer];
      if (commandBuffer == nil) return ThrowError(env, "commandBuffer", kNilResult, "returned nil");
      id<MTLComputeCommandEncoder> encoder = [commandBuffer computeCommandEncoder];
      if (encoder == nil) return ThrowError(env, "computeCommandEncoder", kNilResult, "returned nil");
      [encoder setComputePipelineState:pipeline];
      for (uint32_t i = 0; i < count; i++) {
        if (buffers[i] != nil) {
          [encoder setBuffer:buffers[i] offset:0 atIndex:i];
        } else {
          [encoder setBytes:inlineBytes[i].Data() length:inlineBytes[i].ByteLength() atIndex:i];
        }
      }
      if (sharedMemoryBytes > 0) {
        // Metal requires a multiple of 16 bytes.
        NSUInteger rounded = (static_cast<NSUInteger>(sharedMemoryBytes) + 15) & ~static_cast<NSUInteger>(15);
        [encoder setThreadgroupMemoryLength:rounded atIndex:0];
      }
      [encoder dispatchThreadgroups:gridSize threadsPerThreadgroup:blockSize];
      [encoder endEncoding];

      // Added before commit. Runs on a Metal thread, exactly once: fills the record it
      // owns with plain data, posts it without blocking, never throws and never touches
      // JS; it allocates no record of its own, so it can't lose one to out-of-memory.
      // The queue is unbounded, so a post fails when the threadsafe function is closing
      // (environment teardown), when nobody is left to wait; the record is freed then.
      // Had commit raised, the handler would never run and the record would leak,
      // which is preferred to freeing memory a handler might still use.
      std::shared_ptr<CompletionChannel> channel = channel_;
      CompletionRecord* owned = pendingRecord.release();
      [commandBuffer addCompletedHandler:^(id<MTLCommandBuffer> done) {
        CompletionRecord* record = owned;
        record->status = static_cast<int64_t>(done.status);
        record->gpuStartTime = done.GPUStartTime;
        record->gpuEndTime = done.GPUEndTime;
        NSError* error = done.error;
        if (error != nil) {
          record->errorCode = static_cast<int64_t>(error.code);
          CopyUtf8(record->errorDomain, sizeof record->errorDomain, error.domain);
          CopyUtf8(record->errorMessage, sizeof record->errorMessage, error.localizedDescription);
        }
        if (channel->Post(record) != napi_ok) delete record;
      }];
      [commandBuffer commit];
      return env.Undefined();
    });
  }

  // release(handle): drops the table's reference. Throws for an unknown handle.
  Napi::Value Release(const Napi::CallbackInfo& info) {
    return Guarded(info, "release", [&]() -> Napi::Value {
      Napi::Env env = info.Env();
      Args args(info, "release");
      uint32_t handle = args.Handle(0);
      if (!args.Ok()) return env.Undefined();
      if (!handles_.Erase(handle)) {
        return ThrowError(env, "release", kInvalidHandle, "unknown handle " + std::to_string(handle));
      }
      return env.Undefined();
    });
  }

  // liveHandleCount(): handles not yet released in this environment (leak checks in tests).
  Napi::Value LiveHandleCount(const Napi::CallbackInfo& info) {
    return Guarded(info, "liveHandleCount", [&]() -> Napi::Value {
      return Napi::Number::New(info.Env(), static_cast<double>(handles_.Size()));
    });
  }

  id Lookup(Napi::Env env, const char* api, uint32_t handle, HandleKind kind) {
    id object = handles_.Get(handle, kind);
    if (object == nil) {
      ThrowError(env, api, kInvalidHandle,
                 std::string("no live ") + HandleKindName(kind) + " with handle " + std::to_string(handle));
    }
    return object;
  }

  static bool ReadSize(Napi::Env env, const char* api, Napi::Array dims, const char* label, MTLSize* out) {
    NSUInteger values[3] = {0, 0, 0};
    bool ok = dims.Length() == 3;
    for (uint32_t i = 0; ok && i < 3; i++) {
      Napi::Value value = dims.Get(i);
      double number = value.IsNumber() ? value.As<Napi::Number>().DoubleValue() : 0;
      ok = IsIntegerIn(number, 1, UINT32_MAX);
      values[i] = static_cast<NSUInteger>(number);
    }
    if (!ok) {
      ThrowError(env, api, kInvalidArgument,
                 std::string(label) + " must be an array of 3 positive 32-bit integers");
      return false;
    }
    *out = MTLSizeMake(values[0], values[1], values[2]);
    return true;
  }

  HandleTable handles_;
  std::shared_ptr<CompletionChannel> channel_;
};

}  // namespace
}  // namespace metal_addon

// NODE_API_ADDON pastes the class name into an identifier, so it must be unqualified.
using metal_addon::MetalAddon;
NODE_API_ADDON(MetalAddon)
