import { invoke } from "@tauri-apps/api/core";

/** The only place that talks to the Rust backend; everything else uses services. */
export async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw new Error(typeof error === "string" ? error : String((error as Error)?.message ?? error));
  }
}

export async function callBinaryResponse(command: string, args: Record<string, unknown>): Promise<Uint8Array> {
  const result = await call<ArrayBuffer | number[]>(command, args);
  return result instanceof ArrayBuffer ? new Uint8Array(result) : Uint8Array.from(result);
}

export async function callWithBinaryBody(
  command: string,
  body: Uint8Array,
  headers: Record<string, string>,
): Promise<void> {
  try {
    await invoke(command, body, { headers });
  } catch (error) {
    throw new Error(typeof error === "string" ? error : String((error as Error)?.message ?? error));
  }
}
