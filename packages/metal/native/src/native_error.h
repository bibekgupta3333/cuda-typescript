// Native errors become JS errors that keep the Metal API name, the NSError domain and
// the code (ADR 0004). Nothing here throws a C++ exception: each helper sets a pending
// JS exception and returns `undefined` for the entry point to return.
#pragma once

#import <Foundation/Foundation.h>
#include <napi.h>

namespace metal_addon {

// Codes for failures that have no NSError. Kept in sync with NATIVE_ERROR_CODES in
// src/native/metal-native-api.ts.
inline constexpr const char* kNilResult = "ERR_METAL_NIL_RESULT";      // a Metal call returned nil
inline constexpr const char* kInvalidHandle = "ERR_METAL_INVALID_HANDLE";
inline constexpr const char* kInvalidArgument = "ERR_METAL_INVALID_ARGUMENT";
inline constexpr const char* kOutOfRange = "ERR_METAL_OUT_OF_RANGE";
inline constexpr const char* kObjcException = "ERR_METAL_OBJC_EXCEPTION";
inline constexpr const char* kNotInitialized = "ERR_METAL_NOT_INITIALIZED";

// Builds `Error { message, api, code, domain? }` (not thrown).
Napi::Error MakeError(Napi::Env env, const char* api, const char* code, const std::string& message);

// Builds an error from an NSError: `code` is `error.code`, `domain` is `error.domain`.
Napi::Error MakeNSError(Napi::Env env, const char* api, NSError* error);

// Throws MakeError(...) and returns `undefined`.
Napi::Value ThrowError(Napi::Env env, const char* api, const char* code, const std::string& message);

// Throws MakeNSError(...) and returns `undefined`.
Napi::Value ThrowNSError(Napi::Env env, const char* api, NSError* error);

// Throws the error for an Objective-C exception (`domain` is the exception name).
Napi::Value ThrowNSException(Napi::Env env, const char* api, NSException* exception);

// Runs `body` inside `@autoreleasepool` and converts an Objective-C exception into a
// JS error. Every N-API entry point goes through it: Node's main thread has no
// autorelease pool that ever drains, so an autoreleased MTLBuffer would otherwise
// leak silently (spike S2, Q7).
template <typename Body>
Napi::Value Guarded(const Napi::CallbackInfo& info, const char* api, Body&& body) {
  @autoreleasepool {
    @try {
      return body();
    } @catch (NSException* exception) {
      return ThrowNSException(info.Env(), api, exception);
    }
  }
}

}  // namespace metal_addon
