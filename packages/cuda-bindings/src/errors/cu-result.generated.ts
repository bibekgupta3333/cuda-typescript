// GENERATED FILE: do not edit. Regenerate with
// `node scripts/generate-cuda-result-tables.ts <cuda-python clone>` (WBS 3.4).
// Source: NVIDIA/cuda-python commit c38bf5e, cuda_bindings_13/cuda/bindings/_v2/driver.pyx
// (`_driver_error_factory` for the codes, the `Result` enum for names and descriptions).

/** Every `CUresult` value: numeric code, C enumerator name and NVIDIA's description (empty when the source has none). */
export const CU_RESULT_ENTRIES = Object.freeze([
  {
    code: 0,
    name: 'CUDA_SUCCESS',
    description:
      'The API call returned with no errors. In the case of query calls, this also means that the operation being queried is complete (see `cuEventQuery()` and `cuStreamQuery()`).',
  },
  {
    code: 1,
    name: 'CUDA_ERROR_INVALID_VALUE',
    description:
      'This indicates that one or more of the parameters passed to the API call is not within an acceptable range of values.',
  },
  {
    code: 2,
    name: 'CUDA_ERROR_OUT_OF_MEMORY',
    description:
      'The API call failed because it was unable to allocate enough memory or other resources to perform the requested operation.',
  },
  {
    code: 3,
    name: 'CUDA_ERROR_NOT_INITIALIZED',
    description:
      'This indicates that the CUDA driver has not been initialized with `cuInit()` or that initialization has failed.',
  },
  {
    code: 4,
    name: 'CUDA_ERROR_DEINITIALIZED',
    description: 'This indicates that the CUDA driver is in the process of shutting down.',
  },
  {
    code: 5,
    name: 'CUDA_ERROR_PROFILER_DISABLED',
    description:
      'This indicates profiler is not initialized for this run. This can happen when the application is running with external profiling tools like visual profiler.',
  },
  { code: 6, name: 'CUDA_ERROR_PROFILER_NOT_INITIALIZED', description: '[Deprecated]' },
  { code: 7, name: 'CUDA_ERROR_PROFILER_ALREADY_STARTED', description: '[Deprecated]' },
  { code: 8, name: 'CUDA_ERROR_PROFILER_ALREADY_STOPPED', description: '[Deprecated]' },
  {
    code: 34,
    name: 'CUDA_ERROR_STUB_LIBRARY',
    description:
      'This indicates that the CUDA driver that the application has loaded is a stub library. Applications that run with the stub rather than a real driver loaded will result in CUDA API returning this error.',
  },
  {
    code: 36,
    name: 'CUDA_ERROR_CALL_REQUIRES_NEWER_DRIVER',
    description:
      'This indicates that the API call requires a newer CUDA driver than the one currently installed. Users should install an updated NVIDIA CUDA driver to allow the API call to succeed.',
  },
  {
    code: 46,
    name: 'CUDA_ERROR_DEVICE_UNAVAILABLE',
    description:
      'This indicates that requested CUDA device is unavailable at the current time. Devices are often unavailable due to use of `CU_COMPUTEMODE_EXCLUSIVE_PROCESS` or `CU_COMPUTEMODE_PROHIBITED`.',
  },
  {
    code: 47,
    name: 'CUDA_ERROR_MULTICAST_RESOURCE_FULL',
    description:
      'The API call failed because of a hardware resource required to bind memory to a multicast object is unavailable.',
  },
  {
    code: 100,
    name: 'CUDA_ERROR_NO_DEVICE',
    description:
      'This indicates that no CUDA-capable devices were detected by the installed CUDA driver.',
  },
  {
    code: 101,
    name: 'CUDA_ERROR_INVALID_DEVICE',
    description:
      'This indicates that the device ordinal supplied by the user does not correspond to a valid CUDA device or that the action requested is invalid for the specified device.',
  },
  {
    code: 102,
    name: 'CUDA_ERROR_DEVICE_NOT_LICENSED',
    description: 'This error indicates that the Grid license is not applied.',
  },
  {
    code: 200,
    name: 'CUDA_ERROR_INVALID_IMAGE',
    description:
      'This indicates that the device kernel image is invalid. This can also indicate an invalid CUDA module.',
  },
  {
    code: 201,
    name: 'CUDA_ERROR_INVALID_CONTEXT',
    description:
      'This most frequently indicates that there is no context bound to the current thread. This can also be returned if the context passed to an API call is not a valid handle (such as a context that has had `cuCtxDestroy()` invoked on it). This can also be returned if a user mixes different API versions (i.e. 3010 context with 3020 API calls). See `cuCtxGetApiVersion()` for more details. This can also be returned if the green context passed to an API call was not converted to a `CUcontext` using `cuCtxFromGreenCtx` API.',
  },
  {
    code: 202,
    name: 'CUDA_ERROR_CONTEXT_ALREADY_CURRENT',
    description:
      'This indicated that the context being supplied as a parameter to the API call was already the active context. [Deprecated]',
  },
  {
    code: 205,
    name: 'CUDA_ERROR_MAP_FAILED',
    description: 'This indicates that a map or register operation has failed.',
  },
  {
    code: 206,
    name: 'CUDA_ERROR_UNMAP_FAILED',
    description: 'This indicates that an unmap or unregister operation has failed.',
  },
  {
    code: 207,
    name: 'CUDA_ERROR_ARRAY_IS_MAPPED',
    description:
      'This indicates that the specified array is currently mapped and thus cannot be destroyed.',
  },
  {
    code: 208,
    name: 'CUDA_ERROR_ALREADY_MAPPED',
    description: 'This indicates that the resource is already mapped.',
  },
  {
    code: 209,
    name: 'CUDA_ERROR_NO_BINARY_FOR_GPU',
    description:
      'This indicates that there is no kernel image available that is suitable for the device. This can occur when a user specifies code generation options for a particular CUDA source file that do not include the corresponding device configuration.',
  },
  {
    code: 210,
    name: 'CUDA_ERROR_ALREADY_ACQUIRED',
    description: 'This indicates that a resource has already been acquired.',
  },
  {
    code: 211,
    name: 'CUDA_ERROR_NOT_MAPPED',
    description: 'This indicates that a resource is not mapped.',
  },
  {
    code: 212,
    name: 'CUDA_ERROR_NOT_MAPPED_AS_ARRAY',
    description: 'This indicates that a mapped resource is not available for access as an array.',
  },
  {
    code: 213,
    name: 'CUDA_ERROR_NOT_MAPPED_AS_POINTER',
    description: 'This indicates that a mapped resource is not available for access as a pointer.',
  },
  {
    code: 214,
    name: 'CUDA_ERROR_ECC_UNCORRECTABLE',
    description: 'This indicates that an uncorrectable ECC error was detected during execution.',
  },
  {
    code: 215,
    name: 'CUDA_ERROR_UNSUPPORTED_LIMIT',
    description:
      'This indicates that the `CUlimit` passed to the API call is not supported by the active device.',
  },
  {
    code: 216,
    name: 'CUDA_ERROR_CONTEXT_ALREADY_IN_USE',
    description:
      'This indicates that the `CUcontext` passed to the API call can only be bound to a single CPU thread at a time but is already bound to a CPU thread.',
  },
  {
    code: 217,
    name: 'CUDA_ERROR_PEER_ACCESS_UNSUPPORTED',
    description: 'This indicates that peer access is not supported across the given devices.',
  },
  {
    code: 218,
    name: 'CUDA_ERROR_INVALID_PTX',
    description: 'This indicates that a PTX JIT compilation failed.',
  },
  {
    code: 219,
    name: 'CUDA_ERROR_INVALID_GRAPHICS_CONTEXT',
    description: 'This indicates an error with OpenGL or DirectX context.',
  },
  {
    code: 220,
    name: 'CUDA_ERROR_NVLINK_UNCORRECTABLE',
    description:
      'This indicates that an uncorrectable NVLink error was detected during the execution.',
  },
  {
    code: 221,
    name: 'CUDA_ERROR_JIT_COMPILER_NOT_FOUND',
    description: 'This indicates that the PTX JIT compiler library was not found.',
  },
  {
    code: 222,
    name: 'CUDA_ERROR_UNSUPPORTED_PTX_VERSION',
    description: 'This indicates that the provided PTX was compiled with an unsupported toolchain.',
  },
  {
    code: 223,
    name: 'CUDA_ERROR_JIT_COMPILATION_DISABLED',
    description: 'This indicates that the PTX JIT compilation was disabled.',
  },
  {
    code: 224,
    name: 'CUDA_ERROR_UNSUPPORTED_EXEC_AFFINITY',
    description:
      'This indicates that the `CUexecAffinityType` passed to the API call is not supported by the active device.',
  },
  {
    code: 225,
    name: 'CUDA_ERROR_UNSUPPORTED_DEVSIDE_SYNC',
    description:
      'This indicates that the code to be compiled by the PTX JIT contains unsupported call to cudaDeviceSynchronize.',
  },
  {
    code: 226,
    name: 'CUDA_ERROR_CONTAINED',
    description:
      "This indicates that an exception occurred on the device that is now contained by the GPU's error containment capability. Common causes are - a. Certain types of invalid accesses of peer GPU memory over nvlink b. Certain classes of hardware errors This leaves the process in an inconsistent state and any further CUDA work will return the same error. To continue using CUDA, the process must be terminated and relaunched.",
  },
  {
    code: 227,
    name: 'CUDA_ERROR_INSUFFICIENT_LOADER_VERSION',
    description: 'This indicates that the Loader version is insufficient for fatbin',
  },
  {
    code: 300,
    name: 'CUDA_ERROR_INVALID_SOURCE',
    description:
      'This indicates that the device kernel source is invalid. This includes compilation/linker errors encountered in device code or user error.',
  },
  {
    code: 301,
    name: 'CUDA_ERROR_FILE_NOT_FOUND',
    description: 'This indicates that the file specified was not found.',
  },
  {
    code: 302,
    name: 'CUDA_ERROR_SHARED_OBJECT_SYMBOL_NOT_FOUND',
    description: 'This indicates that a link to a shared object failed to resolve.',
  },
  {
    code: 303,
    name: 'CUDA_ERROR_SHARED_OBJECT_INIT_FAILED',
    description: 'This indicates that initialization of a shared object failed.',
  },
  {
    code: 304,
    name: 'CUDA_ERROR_OPERATING_SYSTEM',
    description: 'This indicates that an OS call failed.',
  },
  {
    code: 400,
    name: 'CUDA_ERROR_INVALID_HANDLE',
    description:
      'This indicates that a resource handle passed to the API call was not valid. Resource handles are opaque types like `CUstream` and `CUevent`.',
  },
  {
    code: 401,
    name: 'CUDA_ERROR_ILLEGAL_STATE',
    description:
      'This indicates that a resource required by the API call is not in a valid state to perform the requested operation.',
  },
  {
    code: 402,
    name: 'CUDA_ERROR_LOSSY_QUERY',
    description:
      'This indicates an attempt was made to introspect an object in a way that would discard semantically important information. This is either due to the object using funtionality newer than the API version used to introspect it or omission of optional return arguments.',
  },
  {
    code: 500,
    name: 'CUDA_ERROR_NOT_FOUND',
    description:
      'This indicates that a named symbol was not found. Examples of symbols are global/constant variable names, driver function names, texture names, and surface names.',
  },
  {
    code: 600,
    name: 'CUDA_ERROR_NOT_READY',
    description:
      'This indicates that asynchronous operations issued previously have not completed yet. This result is not actually an error, but must be indicated differently than `CUDA_SUCCESS` (which indicates completion). Calls that may return this value include `cuEventQuery()` and `cuStreamQuery()`.',
  },
  {
    code: 700,
    name: 'CUDA_ERROR_ILLEGAL_ADDRESS',
    description:
      'While executing a kernel, the device encountered a load or store instruction on an invalid memory address. This leaves the process in an inconsistent state and any further CUDA work will return the same error. To continue using CUDA, the process must be terminated and relaunched.',
  },
  {
    code: 701,
    name: 'CUDA_ERROR_LAUNCH_OUT_OF_RESOURCES',
    description:
      "This indicates that a launch did not occur because it did not have appropriate resources. This error usually indicates that the user has attempted to pass too many arguments to the device kernel, or the kernel launch specifies too many threads for the kernel's register count. Passing arguments of the wrong size (i.e. a 64-bit pointer when a 32-bit int is expected) is equivalent to passing too many arguments and can also result in this error.",
  },
  {
    code: 702,
    name: 'CUDA_ERROR_LAUNCH_TIMEOUT',
    description:
      'This indicates that the device kernel took too long to execute. This can only occur if timeouts are enabled - see the device attribute `CU_DEVICE_ATTRIBUTE_KERNEL_EXEC_TIMEOUT` for more information. This leaves the process in an inconsistent state and any further CUDA work will return the same error. To continue using CUDA, the process must be terminated and relaunched.',
  },
  {
    code: 703,
    name: 'CUDA_ERROR_LAUNCH_INCOMPATIBLE_TEXTURING',
    description: 'This error indicates a kernel launch that uses an incompatible texturing mode.',
  },
  {
    code: 704,
    name: 'CUDA_ERROR_PEER_ACCESS_ALREADY_ENABLED',
    description:
      'This error indicates that a call to `cuCtxEnablePeerAccess()` is trying to re-enable peer access to a context which has already had peer access to it enabled.',
  },
  {
    code: 705,
    name: 'CUDA_ERROR_PEER_ACCESS_NOT_ENABLED',
    description:
      'This error indicates that `cuCtxDisablePeerAccess()` is trying to disable peer access which has not been enabled yet via `cuCtxEnablePeerAccess()`.',
  },
  {
    code: 708,
    name: 'CUDA_ERROR_PRIMARY_CONTEXT_ACTIVE',
    description:
      'This error indicates that the primary context for the specified device has already been initialized.',
  },
  {
    code: 709,
    name: 'CUDA_ERROR_CONTEXT_IS_DESTROYED',
    description:
      'This error indicates that the context current to the calling thread has been destroyed using `cuCtxDestroy`, or is a primary context which has not yet been initialized.',
  },
  {
    code: 710,
    name: 'CUDA_ERROR_ASSERT',
    description:
      'A device-side assert triggered during kernel execution. The context cannot be used anymore, and must be destroyed. All existing device memory allocations from this context are invalid and must be reconstructed if the program is to continue using CUDA.',
  },
  {
    code: 711,
    name: 'CUDA_ERROR_TOO_MANY_PEERS',
    description:
      'This error indicates that the hardware resources required to enable peer access have been exhausted for one or more of the devices passed to `cuCtxEnablePeerAccess()`.',
  },
  {
    code: 712,
    name: 'CUDA_ERROR_HOST_MEMORY_ALREADY_REGISTERED',
    description:
      'This error indicates that the memory range passed to `cuMemHostRegister()` has already been registered.',
  },
  {
    code: 713,
    name: 'CUDA_ERROR_HOST_MEMORY_NOT_REGISTERED',
    description:
      'This error indicates that the pointer passed to `cuMemHostUnregister()` does not correspond to any currently registered memory region.',
  },
  {
    code: 714,
    name: 'CUDA_ERROR_HARDWARE_STACK_ERROR',
    description:
      'While executing a kernel, the device encountered a stack error. This can be due to stack corruption or exceeding the stack size limit. This leaves the process in an inconsistent state and any further CUDA work will return the same error. To continue using CUDA, the process must be terminated and relaunched.',
  },
  {
    code: 715,
    name: 'CUDA_ERROR_ILLEGAL_INSTRUCTION',
    description:
      'While executing a kernel, the device encountered an illegal instruction. This leaves the process in an inconsistent state and any further CUDA work will return the same error. To continue using CUDA, the process must be terminated and relaunched.',
  },
  {
    code: 716,
    name: 'CUDA_ERROR_MISALIGNED_ADDRESS',
    description:
      'While executing a kernel, the device encountered a load or store instruction on a memory address which is not aligned. This leaves the process in an inconsistent state and any further CUDA work will return the same error. To continue using CUDA, the process must be terminated and relaunched.',
  },
  {
    code: 717,
    name: 'CUDA_ERROR_INVALID_ADDRESS_SPACE',
    description:
      'While executing a kernel, the device encountered an instruction which can only operate on memory locations in certain address spaces (global, shared, or local), but was supplied a memory address not belonging to an allowed address space. This leaves the process in an inconsistent state and any further CUDA work will return the same error. To continue using CUDA, the process must be terminated and relaunched.',
  },
  {
    code: 718,
    name: 'CUDA_ERROR_INVALID_PC',
    description:
      'While executing a kernel, the device program counter wrapped its address space. This leaves the process in an inconsistent state and any further CUDA work will return the same error. To continue using CUDA, the process must be terminated and relaunched.',
  },
  {
    code: 719,
    name: 'CUDA_ERROR_LAUNCH_FAILED',
    description:
      'An exception occurred on the device while executing a kernel. Common causes include dereferencing an invalid device pointer and accessing out of bounds shared memory. Less common cases can be system specific - more information about these cases can be found in the system specific user guide. This leaves the process in an inconsistent state and any further CUDA work will return the same error. To continue using CUDA, the process must be terminated and relaunched.',
  },
  {
    code: 720,
    name: 'CUDA_ERROR_COOPERATIVE_LAUNCH_TOO_LARGE',
    description:
      'This error indicates that the number of blocks launched per grid for a kernel that was launched via either `cuLaunchCooperativeKernel` or `cuLaunchCooperativeKernelMultiDevice` exceeds the maximum number of blocks as allowed by `cuOccupancyMaxActiveBlocksPerMultiprocessor` or `cuOccupancyMaxActiveBlocksPerMultiprocessorWithFlags` times the number of multiprocessors as specified by the device attribute `CU_DEVICE_ATTRIBUTE_MULTIPROCESSOR_COUNT`.',
  },
  {
    code: 721,
    name: 'CUDA_ERROR_TENSOR_MEMORY_LEAK',
    description:
      'An exception occurred on the device while exiting a kernel using tensor memory: the tensor memory was not completely deallocated. This leaves the process in an inconsistent state and any further CUDA work will return the same error. To continue using CUDA, the process must be terminated and relaunched.',
  },
  {
    code: 800,
    name: 'CUDA_ERROR_NOT_PERMITTED',
    description: 'This error indicates that the attempted operation is not permitted.',
  },
  {
    code: 801,
    name: 'CUDA_ERROR_NOT_SUPPORTED',
    description:
      'This error indicates that the attempted operation is not supported on the current system or device.',
  },
  {
    code: 802,
    name: 'CUDA_ERROR_SYSTEM_NOT_READY',
    description:
      'This error indicates that the system is not yet ready to start any CUDA work. To continue using CUDA, verify the system configuration is in a valid state and all required driver daemons are actively running. More information about this error can be found in the system specific user guide.',
  },
  {
    code: 803,
    name: 'CUDA_ERROR_SYSTEM_DRIVER_MISMATCH',
    description:
      'This error indicates that there is a mismatch between the versions of the display driver and the CUDA driver. Refer to the compatibility documentation for supported versions.',
  },
  {
    code: 804,
    name: 'CUDA_ERROR_COMPAT_NOT_SUPPORTED_ON_DEVICE',
    description:
      'This error indicates that the system was upgraded to run with forward compatibility but the visible hardware detected by CUDA does not support this configuration. Refer to the compatibility documentation for the supported hardware matrix or ensure that only supported hardware is visible during initialization via the CUDA_VISIBLE_DEVICES environment variable.',
  },
  {
    code: 805,
    name: 'CUDA_ERROR_MPS_CONNECTION_FAILED',
    description:
      'This error indicates that the MPS client failed to connect to the MPS control daemon or the MPS server.',
  },
  {
    code: 806,
    name: 'CUDA_ERROR_MPS_RPC_FAILURE',
    description:
      'This error indicates that the remote procedural call between the MPS server and the MPS client failed.',
  },
  {
    code: 807,
    name: 'CUDA_ERROR_MPS_SERVER_NOT_READY',
    description:
      'This error indicates that the MPS server is not ready to accept new MPS client requests. This error can be returned when the MPS server is in the process of recovering from a fatal failure.',
  },
  {
    code: 808,
    name: 'CUDA_ERROR_MPS_MAX_CLIENTS_REACHED',
    description:
      'This error indicates that the hardware resources required to create MPS client have been exhausted.',
  },
  {
    code: 809,
    name: 'CUDA_ERROR_MPS_MAX_CONNECTIONS_REACHED',
    description:
      'This error indicates the the hardware resources required to support device connections have been exhausted.',
  },
  {
    code: 810,
    name: 'CUDA_ERROR_MPS_CLIENT_TERMINATED',
    description:
      'This error indicates that the MPS client has been terminated by the server. To continue using CUDA, the process must be terminated and relaunched.',
  },
  {
    code: 811,
    name: 'CUDA_ERROR_CDP_NOT_SUPPORTED',
    description:
      'This error indicates that the module is using CUDA Dynamic Parallelism, but the current configuration, like MPS, does not support it.',
  },
  {
    code: 812,
    name: 'CUDA_ERROR_CDP_VERSION_MISMATCH',
    description:
      'This error indicates that a module contains an unsupported interaction between different versions of CUDA Dynamic Parallelism.',
  },
  {
    code: 900,
    name: 'CUDA_ERROR_STREAM_CAPTURE_UNSUPPORTED',
    description:
      'This error indicates that the operation is not permitted when the stream is capturing.',
  },
  {
    code: 901,
    name: 'CUDA_ERROR_STREAM_CAPTURE_INVALIDATED',
    description:
      'This error indicates that the current capture sequence on the stream has been invalidated due to a previous error.',
  },
  {
    code: 902,
    name: 'CUDA_ERROR_STREAM_CAPTURE_MERGE',
    description:
      'This error indicates that the operation would have resulted in a merge of two independent capture sequences.',
  },
  {
    code: 903,
    name: 'CUDA_ERROR_STREAM_CAPTURE_UNMATCHED',
    description: 'This error indicates that the capture was not initiated in this stream.',
  },
  {
    code: 904,
    name: 'CUDA_ERROR_STREAM_CAPTURE_UNJOINED',
    description:
      'This error indicates that the capture sequence contains a fork that was not joined to the primary stream.',
  },
  {
    code: 905,
    name: 'CUDA_ERROR_STREAM_CAPTURE_ISOLATION',
    description:
      'This error indicates that a dependency would have been created which crosses the capture sequence boundary. Only implicit in-stream ordering dependencies are allowed to cross the boundary.',
  },
  {
    code: 906,
    name: 'CUDA_ERROR_STREAM_CAPTURE_IMPLICIT',
    description:
      'This error indicates a disallowed implicit dependency on a current capture sequence from cudaStreamLegacy.',
  },
  {
    code: 907,
    name: 'CUDA_ERROR_CAPTURED_EVENT',
    description:
      'This error indicates that the operation is not permitted on an event which was last recorded in a capturing stream.',
  },
  {
    code: 908,
    name: 'CUDA_ERROR_STREAM_CAPTURE_WRONG_THREAD',
    description:
      'A stream capture sequence not initiated with the `CU_STREAM_CAPTURE_MODE_RELAXED` argument to `cuStreamBeginCapture` was passed to `cuStreamEndCapture` in a different thread.',
  },
  {
    code: 909,
    name: 'CUDA_ERROR_TIMEOUT',
    description:
      'This error indicates that the timeout specified for the wait operation has lapsed.',
  },
  {
    code: 910,
    name: 'CUDA_ERROR_GRAPH_EXEC_UPDATE_FAILURE',
    description:
      'This error indicates that the graph update was not performed because it included changes which violated constraints specific to instantiated graph update.',
  },
  {
    code: 911,
    name: 'CUDA_ERROR_EXTERNAL_DEVICE',
    description:
      "This indicates that an error has occurred in a device outside of GPU. It can be a synchronous error w.r.t. CUDA API or an asynchronous error from the external device. In case of asynchronous error, it means that if cuda was waiting for an external device's signal before consuming shared data, the external device signaled an error indicating that the data is not valid for consumption. This leaves the process in an inconsistent state and any further CUDA work will return the same error. To continue using CUDA, the process must be terminated and relaunched. In case of synchronous error, it means that one or more external devices have encountered an error and cannot complete the operation.",
  },
  {
    code: 912,
    name: 'CUDA_ERROR_INVALID_CLUSTER_SIZE',
    description: 'Indicates a kernel launch error due to cluster misconfiguration.',
  },
  {
    code: 913,
    name: 'CUDA_ERROR_FUNCTION_NOT_LOADED',
    description:
      'Indiciates a function handle is not loaded when calling an API that requires a loaded function.',
  },
  {
    code: 914,
    name: 'CUDA_ERROR_INVALID_RESOURCE_TYPE',
    description:
      'This error indicates one or more resources passed in are not valid resource types for the operation.',
  },
  {
    code: 915,
    name: 'CUDA_ERROR_INVALID_RESOURCE_CONFIGURATION',
    description:
      'This error indicates one or more resources are insufficient or non-applicable for the operation.',
  },
  {
    code: 916,
    name: 'CUDA_ERROR_KEY_ROTATION',
    description: 'This error indicates that an error happened during the key rotation sequence.',
  },
  {
    code: 917,
    name: 'CUDA_ERROR_STREAM_DETACHED',
    description:
      "This error indicates that the requested operation is not permitted because the stream is in a detached state. This can occur if the green context associated with the stream has been destroyed, limiting the stream's operational capabilities.",
  },
  {
    code: 918,
    name: 'CUDA_ERROR_GRAPH_RECAPTURE_FAILURE',
    description: 'This error indicates that a graph recapture failed and had to be terminated.',
  },
  {
    code: 919,
    name: 'CUDA_ERROR_FABRIC_NOT_READY',
    description:
      'The GPU fabric is not ready within the bounded wait while the fabric manager probe is still in progress (or not converging in time). Applications may retry after a delay; for the initialization wait budget, see environment variables such as CUDA_FABRIC_INIT_TIMEOUT_MS. The CUDA Runtime uses the same value as `cudaErrorFabricNotReady`.',
  },
  {
    code: 999,
    name: 'CUDA_ERROR_UNKNOWN',
    description: 'This indicates that an unknown internal error has occurred.',
  },
] as const);
