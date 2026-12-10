#include "compile_worker.h"

#include "native_error.h"

namespace metal_addon {

CompileWorker::CompileWorker(Napi::Env env, id<MTLDevice> device, std::string source,
                             std::string entryPoint, Register registerPipeline)
    : Napi::AsyncWorker(env, "cuda-typescript.metal.compile"),
      deferred_(Napi::Promise::Deferred::New(env)),
      device_(device),
      source_(std::move(source)),
      entryPoint_(std::move(entryPoint)),
      register_(std::move(registerPipeline)) {}

void CompileWorker::Execute() {
  // A worker thread has no autorelease pool either; drain one per compile.
  @autoreleasepool {
    @try {
      NSString* source = [[NSString alloc] initWithBytes:source_.data()
                                                  length:source_.size()
                                                encoding:NSUTF8StringEncoding];
      NSString* entryPoint = [[NSString alloc] initWithBytes:entryPoint_.data()
                                                      length:entryPoint_.size()
                                                    encoding:NSUTF8StringEncoding];
      if (source == nil || entryPoint == nil) {
        failedApi_ = "newLibraryWithSource:options:error:";
        failedCode_ = kInvalidArgument;
        failedMessage_ = "source or entry point is not valid UTF-8";
        return;
      }
      NSError* error = nil;
      id<MTLLibrary> library = [device_ newLibraryWithSource:source options:nil error:&error];
      if (library == nil) {
        failedApi_ = "newLibraryWithSource:options:error:";
        failedError_ = error;
        failedCode_ = kNilResult;
        failedMessage_ = "returned nil without an NSError";
        return;
      }
      id<MTLFunction> function = [library newFunctionWithName:entryPoint];
      if (function == nil) {
        failedApi_ = "newFunctionWithName:";
        failedCode_ = kNilResult;
        failedMessage_ = "the library has no function named \"" + entryPoint_ + "\"";
        return;
      }
      pipeline_ = [device_ newComputePipelineStateWithFunction:function error:&error];
      if (pipeline_ == nil) {
        failedApi_ = "newComputePipelineStateWithFunction:error:";
        failedError_ = error;
        failedCode_ = kNilResult;
        failedMessage_ = "returned nil without an NSError";
      }
    } @catch (NSException* exception) {
      failedApi_ = "compilePipeline";
      failedCode_ = kObjcException;
      const char* name = exception.name.UTF8String;
      const char* reason = exception.reason.UTF8String;
      failedMessage_ = std::string(name != nullptr ? name : "NSException") + ": " +
                       (reason != nullptr ? reason : "");
      pipeline_ = nil;
    }
  }
}

void CompileWorker::OnOK() {
  Napi::Env env = Env();
  @autoreleasepool {
    if (failedApi_ != nullptr) {
      Napi::Error error = failedError_ != nil
                              ? MakeNSError(env, failedApi_, failedError_)
                              : MakeError(env, failedApi_, failedCode_, failedMessage_);
      deferred_.Reject(error.Value());
      return;
    }
    Napi::Object result = Napi::Object::New(env);
    result.Set("handle", Napi::Number::New(env, register_(pipeline_)));
    result.Set("maxTotalThreadsPerThreadgroup",
               Napi::Number::New(env, static_cast<double>(pipeline_.maxTotalThreadsPerThreadgroup)));
    result.Set("threadExecutionWidth",
               Napi::Number::New(env, static_cast<double>(pipeline_.threadExecutionWidth)));
    result.Set("staticThreadgroupMemoryLength",
               Napi::Number::New(env, static_cast<double>(pipeline_.staticThreadgroupMemoryLength)));
    pipeline_ = nil;  // the handle table holds it now
    deferred_.Resolve(result);
  }
}

void CompileWorker::OnError(const Napi::Error& error) { deferred_.Reject(error.Value()); }

}  // namespace metal_addon
