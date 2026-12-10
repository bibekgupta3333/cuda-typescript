// Carries command-buffer completions from Metal's completion threads to JS
// (ADR 0009, Metal mechanism; spike S2).
//
// Rules this class enforces:
// - A completed handler only fills a CompletionRecord (plain data, no Objective-C, no
//   JS) and posts it with a non-blocking threadsafe-function call. It never throws.
// - Every post takes `mutex_` and checks `alive_`, which the threadsafe function's
//   finalizer clears under the same mutex. Node deletes a threadsafe function at
//   environment teardown (worker exit) whatever its thread count, and Metal may still
//   run handlers afterwards; an unguarded post then uses a freed function (S2 Q8).
// - Handlers hold the channel through a shared_ptr, so it outlives both the
//   environment and the last in-flight command buffer.
#pragma once

#include <napi.h>

#include <cstdint>
#include <memory>
#include <mutex>

namespace metal_addon {

// One completed command buffer. Field for field the same as `CompletionRecord` in
// src/native/metal-native-api.ts, which fault injection (WBS 10.5a) fills by hand.
struct CompletionRecord {
  double id = 0;              // submission id chosen by JS
  int64_t status = 0;         // MTLCommandBufferStatus
  int64_t errorCode = 0;      // NSError code (MTLCommandBufferError), 0 when no error
  char errorDomain[128] = {};   // NSError domain, empty when no error
  char errorMessage[512] = {};  // NSError localizedDescription, empty when no error
  double gpuStartTime = 0;    // seconds, MTLCommandBuffer.GPUStartTime
  double gpuEndTime = 0;      // seconds, MTLCommandBuffer.GPUEndTime
};

class CompletionChannel {
 public:
  // Creates the threadsafe function (unref'd) that calls `onComplete(record)` on the
  // JS thread. `self` is the shared_ptr owning this channel; the finalizer keeps a copy.
  static napi_status Start(Napi::Env env, Napi::Function onComplete,
                           const std::shared_ptr<CompletionChannel>& self);

  // Any thread. Takes ownership of `record` on napi_ok; otherwise the caller deletes it.
  // Never blocks: a full or closing queue returns an error status.
  napi_status Post(CompletionRecord* record);

  // JS thread only. Refs or unrefs the threadsafe function, so pending waits keep
  // the process alive and nothing else does.
  void SetKeepAlive(Napi::Env env, bool keepAlive);

 private:
  static void CallJs(Napi::Env env, Napi::Function onComplete, CompletionChannel* context,
                     CompletionRecord* record);
  using Tsfn = Napi::TypedThreadSafeFunction<CompletionChannel, CompletionRecord, CallJs>;

  std::mutex mutex_;
  bool alive_ = false;  // guarded by mutex_
  Tsfn tsfn_;
};

}  // namespace metal_addon
