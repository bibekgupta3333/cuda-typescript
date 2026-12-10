// Compiles MSL source into a compute pipeline off the JS thread (runtime compilation
// with newLibraryWithSource; no offline `metal` compiler, so Command Line Tools suffice).
#pragma once

#import <Metal/Metal.h>
#include <napi.h>

#include <functional>
#include <string>

namespace metal_addon {

class CompileWorker : public Napi::AsyncWorker {
 public:
  // Called on the JS thread with the new pipeline; returns its handle.
  using Register = std::function<uint32_t(id<MTLComputePipelineState>)>;

  CompileWorker(Napi::Env env, id<MTLDevice> device, std::string source, std::string entryPoint,
                Register registerPipeline);

  Napi::Promise Promise() const { return deferred_.Promise(); }

 protected:
  void Execute() override;  // libuv worker thread: no JS
  void OnOK() override;     // JS thread
  void OnError(const Napi::Error& error) override;

 private:
  Napi::Promise::Deferred deferred_;
  id<MTLDevice> device_;
  std::string source_;
  std::string entryPoint_;
  Register register_;

  id<MTLComputePipelineState> pipeline_;
  // Failure, filled by Execute and turned into a JS error by OnOK.
  const char* failedApi_ = nullptr;
  NSError* failedError_;                  // set for NSError failures
  std::string failedMessage_;             // set for nil results and exceptions
  const char* failedCode_ = nullptr;      // set for nil results and exceptions
};

}  // namespace metal_addon
