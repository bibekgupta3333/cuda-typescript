/**
 * The only file-system access the pathfinder needs. Injected so the search is
 * testable without touching the disk.
 */
export interface FileSystemProbe {
  /** Whether `path` exists and is a file (symlinks followed). Never throws. */
  isFile(path: string): boolean;
  /** Entry names in `dir`, or an empty list if it doesn't exist or can't be read. Never throws. */
  listDirectory(dir: string): readonly string[];
}
