#include "handle_table.h"

namespace metal_addon {

const char* HandleKindName(HandleKind kind) {
  switch (kind) {
    case HandleKind::Device:
      return "device";
    case HandleKind::CommandQueue:
      return "command queue";
    case HandleKind::Buffer:
      return "buffer";
    case HandleKind::Pipeline:
      return "pipeline";
  }
  return "object";
}

uint32_t HandleTable::Put(HandleKind kind, id object) {
  // Handles are never reused within an environment, so a stale handle can't alias a
  // newer object. 2^32 - 1 handles per environment is far beyond any real workload.
  uint32_t handle = next_++;
  entries_.emplace(handle, Entry{kind, object});
  return handle;
}

id HandleTable::Get(uint32_t handle, HandleKind kind) const {
  auto it = entries_.find(handle);
  if (it == entries_.end() || it->second.kind != kind) return nil;
  return it->second.object;
}

bool HandleTable::Erase(uint32_t handle) { return entries_.erase(handle) > 0; }

}  // namespace metal_addon
