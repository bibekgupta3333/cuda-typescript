// Per-environment table from JS handles (positive integers) to strong Objective-C
// references. Releasing a handle drops the table's reference; ARC frees the object
// once nothing else (for example an in-flight command buffer) retains it.
#pragma once

#import <Foundation/Foundation.h>
#include <cstdint>
#include <unordered_map>

namespace metal_addon {

enum class HandleKind : uint8_t { Device, CommandQueue, Buffer, Pipeline };

const char* HandleKindName(HandleKind kind);

class HandleTable {
 public:
  // Stores `object` (never nil) and returns its new handle.
  uint32_t Put(HandleKind kind, id object);

  // The object behind `handle`, or nil if the handle is unknown or of another kind.
  id Get(uint32_t handle, HandleKind kind) const;

  // Drops the table's reference. Returns false if the handle is unknown.
  bool Erase(uint32_t handle);

  size_t Size() const { return entries_.size(); }

 private:
  struct Entry {
    HandleKind kind;
    id object;  // strong under ARC
  };
  std::unordered_map<uint32_t, Entry> entries_;
  uint32_t next_ = 1;
};

}  // namespace metal_addon
