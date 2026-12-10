// Metal compute probe (WBS 10.16).
//
// Answers one question: can this machine (a developer Mac or a GitHub-hosted
// macOS runner) run Metal compute? It prints the default device and its
// capabilities, compiles a vectorAdd kernel from MSL source at runtime
// (`newLibraryWithSource`, no offline `metal` compiler), runs it on 1M floats
// and checks every element against a CPU reference.
//
// Run: swift scripts/metal-probe/probe.swift
// Exit codes: 0 compute verified, 1 no Metal device, 2 compile/pipeline
// failure, 3 command buffer failure, 4 wrong results.

import Foundation
import Metal
import MetalPerformanceShaders

let elementCount = 1 << 20
let kernelSource = """
#include <metal_stdlib>
using namespace metal;

kernel void vector_add(device const float* a [[buffer(0)]],
                       device const float* b [[buffer(1)]],
                       device float* out [[buffer(2)]],
                       constant uint& n [[buffer(3)]],
                       uint i [[thread_position_in_grid]]) {
    if (i < n) {
        out[i] = a[i] + b[i];
    }
}
"""

func log(_ message: String) {
    print("[metal-probe] \(message)")
}

func fail(_ code: Int32, _ message: String) -> Never {
    log("FAIL: \(message)")
    exit(code)
}

func millis(since start: DispatchTime) -> String {
    let ns = DispatchTime.now().uptimeNanoseconds - start.uptimeNanoseconds
    return String(format: "%.2f ms", Double(ns) / 1_000_000)
}

let info = ProcessInfo.processInfo
log("os: \(info.operatingSystemVersionString)")
#if arch(arm64)
log("arch: arm64")
#elseif arch(x86_64)
log("arch: x86_64")
#endif
log("cpu cores: \(info.processorCount), memory: \(info.physicalMemory / 1_048_576) MiB")

let all = MTLCopyAllDevices()
log("MTLCopyAllDevices count: \(all.count) [\(all.map { $0.name }.joined(separator: ", "))]")

guard let device = MTLCreateSystemDefaultDevice() else {
    fail(1, "MTLCreateSystemDefaultDevice() returned nil (no Metal device)")
}

log("device: \(device.name)")
log("registryID: \(device.registryID)")
log("hasUnifiedMemory: \(device.hasUnifiedMemory)")
log("isLowPower: \(device.isLowPower), isHeadless: \(device.isHeadless), isRemovable: \(device.isRemovable)")
log("recommendedMaxWorkingSetSize: \(device.recommendedMaxWorkingSetSize / 1_048_576) MiB")
log("maxBufferLength: \(device.maxBufferLength / 1_048_576) MiB")
let maxTg = device.maxThreadsPerThreadgroup
log("maxThreadsPerThreadgroup: \(maxTg.width)x\(maxTg.height)x\(maxTg.depth)")
log("maxThreadgroupMemoryLength: \(device.maxThreadgroupMemoryLength)")
log("supportsRaytracing: \(device.supportsRaytracing)")
log("MPSSupportsMTLDevice: \(MPSSupportsMTLDevice(device))")

var families: [(String, MTLGPUFamily)] = [
    ("apple1", .apple1), ("apple2", .apple2), ("apple3", .apple3), ("apple4", .apple4),
    ("apple5", .apple5), ("apple6", .apple6), ("apple7", .apple7), ("apple8", .apple8),
    ("apple9", .apple9), ("mac2", .mac2), ("common1", .common1), ("common2", .common2),
    ("common3", .common3), ("metal3", .metal3),
]
// `.metal4` only exists in the macOS 26 SDK (Swift 6.2 toolchains); older
// runner images ship Xcode 16, so guard at compile time as well as at run time.
#if compiler(>=6.2)
if #available(macOS 26.0, *) {
    families.append(("metal4", .metal4))
}
#endif
for (name, family) in families {
    log("supportsFamily(\(name)): \(device.supportsFamily(family))")
}

guard let queue = device.makeCommandQueue() else {
    fail(3, "makeCommandQueue() returned nil")
}

let compileStart = DispatchTime.now()
let library: MTLLibrary
do {
    library = try device.makeLibrary(source: kernelSource, options: nil)
} catch {
    let ns = error as NSError
    fail(2, "newLibraryWithSource failed: domain=\(ns.domain) code=\(ns.code) \(ns.localizedDescription)")
}
guard let function = library.makeFunction(name: "vector_add") else {
    fail(2, "makeFunction(vector_add) returned nil")
}
let pipeline: MTLComputePipelineState
do {
    pipeline = try device.makeComputePipelineState(function: function)
} catch {
    let ns = error as NSError
    fail(2, "makeComputePipelineState failed: domain=\(ns.domain) code=\(ns.code) \(ns.localizedDescription)")
}
log("compile + pipeline: \(millis(since: compileStart))")
log("pipeline maxTotalThreadsPerThreadgroup: \(pipeline.maxTotalThreadsPerThreadgroup), threadExecutionWidth: \(pipeline.threadExecutionWidth)")

let byteCount = elementCount * MemoryLayout<Float>.stride
guard
    let bufA = device.makeBuffer(length: byteCount, options: .storageModeShared),
    let bufB = device.makeBuffer(length: byteCount, options: .storageModeShared),
    let bufOut = device.makeBuffer(length: byteCount, options: .storageModeShared)
else {
    fail(3, "makeBuffer(\(byteCount) bytes, shared) returned nil")
}
let a = bufA.contents().bindMemory(to: Float.self, capacity: elementCount)
let b = bufB.contents().bindMemory(to: Float.self, capacity: elementCount)
for i in 0..<elementCount {
    a[i] = Float(i)
    b[i] = Float(2 * i) + 0.5
}
var n = UInt32(elementCount)

let width = pipeline.threadExecutionWidth
let tgSize = min(pipeline.maxTotalThreadsPerThreadgroup, 256)
let groups = (elementCount + tgSize - 1) / tgSize
log("dispatch: \(groups) threadgroups x \(tgSize) threads (simd width \(width))")

func runOnce() -> (MTLCommandBuffer, String) {
    guard let cmd = queue.makeCommandBuffer(), let enc = cmd.makeComputeCommandEncoder() else {
        fail(3, "makeCommandBuffer/makeComputeCommandEncoder returned nil")
    }
    enc.setComputePipelineState(pipeline)
    enc.setBuffer(bufA, offset: 0, index: 0)
    enc.setBuffer(bufB, offset: 0, index: 1)
    enc.setBuffer(bufOut, offset: 0, index: 2)
    enc.setBytes(&n, length: MemoryLayout<UInt32>.size, index: 3)
    enc.dispatchThreadgroups(
        MTLSize(width: groups, height: 1, depth: 1),
        threadsPerThreadgroup: MTLSize(width: tgSize, height: 1, depth: 1))
    enc.endEncoding()
    let start = DispatchTime.now()
    cmd.commit()
    cmd.waitUntilCompleted()
    let wall = millis(since: start)
    if cmd.status != .completed {
        let ns = cmd.error.map { $0 as NSError }
        fail(3, "command buffer status=\(cmd.status.rawValue) domain=\(ns?.domain ?? "-") code=\(ns?.code ?? 0) \(ns?.localizedDescription ?? "")")
    }
    return (cmd, wall)
}

for iteration in 1...3 {
    let (cmd, wall) = runOnce()
    let gpuMs = (cmd.gpuEndTime - cmd.gpuStartTime) * 1000
    log(String(format: "run %d: wall %@, gpu %.3f ms", iteration, wall, gpuMs))
}

let out = bufOut.contents().bindMemory(to: Float.self, capacity: elementCount)
var mismatches = 0
for i in 0..<elementCount where out[i] != a[i] + b[i] {
    if mismatches < 5 {
        log("mismatch at \(i): got \(out[i]), want \(a[i] + b[i])")
    }
    mismatches += 1
}
if mismatches > 0 {
    fail(4, "\(mismatches) of \(elementCount) elements wrong")
}
log("PASS: vectorAdd verified on \(elementCount) elements on \(device.name)")
