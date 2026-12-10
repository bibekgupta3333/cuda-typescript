#include "completion_channel.h"

namespace metal_addon {

napi_status CompletionChannel::Start(Napi::Env env, Napi::Function onComplete,
                                     const std::shared_ptr<CompletionChannel>& self) {
  // The finalizer owns one reference, so the channel survives until both the
  // environment and every handler that captured it are gone.
  auto* finalizerRef = new std::shared_ptr<CompletionChannel>(self);
  Tsfn tsfn = Tsfn::New(
      env, onComplete, "cuda-typescript.metal.completion", /* maxQueueSize: unlimited */ 0,
      /* initialThreadCount */ 1, self.get(),
      [](Napi::Env, std::shared_ptr<CompletionChannel>* ref, CompletionChannel*) {
        {
          std::lock_guard<std::mutex> lock((*ref)->mutex_);
          (*ref)->alive_ = false;
        }
        delete ref;
      },
      finalizerRef);
  if (env.IsExceptionPending()) {
    delete finalizerRef;
    return napi_pending_exception;
  }
  std::lock_guard<std::mutex> lock(self->mutex_);
  self->tsfn_ = tsfn;
  self->alive_ = true;
  // Unref'd until a wait is pending: work nobody waits on never keeps the process alive.
  self->tsfn_.Unref(env);
  return napi_ok;
}

napi_status CompletionChannel::Post(CompletionRecord* record) {
  std::lock_guard<std::mutex> lock(mutex_);
  return alive_ ? tsfn_.NonBlockingCall(record) : napi_closing;
}

void CompletionChannel::SetKeepAlive(Napi::Env env, bool keepAlive) {
  std::lock_guard<std::mutex> lock(mutex_);
  if (!alive_) return;
  if (keepAlive) {
    tsfn_.Ref(env);
  } else {
    tsfn_.Unref(env);
  }
}

void CompletionChannel::CallJs(Napi::Env env, Napi::Function onComplete, CompletionChannel*,
                               CompletionRecord* record) {
  // env is null when Node drains the queue during teardown: just free the record.
  if (env != nullptr && onComplete != nullptr) {
    Napi::Object js = Napi::Object::New(env);
    js.Set("id", Napi::Number::New(env, record->id));
    js.Set("status", Napi::Number::New(env, static_cast<double>(record->status)));
    js.Set("errorCode", Napi::Number::New(env, static_cast<double>(record->errorCode)));
    js.Set("errorDomain", Napi::String::New(env, record->errorDomain));
    js.Set("errorMessage", Napi::String::New(env, record->errorMessage));
    js.Set("gpuStartTime", Napi::Number::New(env, record->gpuStartTime));
    js.Set("gpuEndTime", Napi::Number::New(env, record->gpuEndTime));
    // The JS callback only queues the record (it settles nothing), so it can't throw
    // in normal operation; if it ever did, Node reports it as an uncaught exception.
    onComplete.Call({js});
  }
  delete record;
}

}  // namespace metal_addon
