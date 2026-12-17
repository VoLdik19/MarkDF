import type { DirEntry, FileInfo } from "../domain/file";
import { call, callBinaryResponse, callWithBinaryBody } from "./ipc";
import type { FileService } from "./types";

export class TauriFileService implements FileService {
  info(path: string): Promise<FileInfo> {
    return call<FileInfo>("file_info", { path });
  }

  readBytes(path: string): Promise<Uint8Array> {
    return callBinaryResponse("read_file_bytes", { path });
  }

  readText(path: string): Promise<string> {
    return call<string>("read_file_text", { path });
  }

  async writeText(path: string, content: string): Promise<void> {
    await call<void>("write_file_text", { path, content });
  }

  writeBytes(path: string, data: Uint8Array): Promise<void> {
    return callWithBinaryBody("write_file_bytes", data, { "x-path": encodeURIComponent(path) });
  }

  listDir(path: string): Promise<DirEntry[]> {
    return call<DirEntry[]>("list_dir", { path });
  }
}
