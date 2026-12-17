/** Path helpers that understand both Windows and POSIX separators. */

export function basename(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] ?? path;
}

export function dirname(path: string): string {
  const i = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return i <= 0 ? (i === 0 ? path.slice(0, 1) : "") : path.slice(0, i);
}

export function extname(path: string): string {
  const name = basename(path);
  const i = name.lastIndexOf(".");
  return i <= 0 ? "" : name.slice(i + 1).toLowerCase();
}

export function stem(path: string): string {
  const name = basename(path);
  const i = name.lastIndexOf(".");
  return i <= 0 ? name : name.slice(0, i);
}

export function separatorOf(path: string): string {
  return path.includes("\\") && !path.includes("/") ? "\\" : path.includes("\\") ? "\\" : "/";
}

export function join(dir: string, name: string): string {
  const sep = separatorOf(dir);
  return dir.endsWith("/") || dir.endsWith("\\") ? dir + name : dir + sep + name;
}

export function isUrl(value: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(value) && !/^[a-z]:[\\/]/i.test(value);
}

export function isAbsolutePath(value: string): boolean {
  return /^[a-z]:[\\/]/i.test(value) || value.startsWith("/") || value.startsWith("\\\\");
}

/** Resolves `relative` (which may contain ./ and ../) against the folder of `fromFile`. */
export function resolveRelative(fromFile: string, relative: string): string {
  const clean = decodeURI(relative.split(/[?#]/)[0] ?? "");
  if (isAbsolutePath(clean)) return clean;
  const sep = separatorOf(fromFile);
  const base = dirname(fromFile).split(/[\\/]/);
  for (const part of clean.split(/[\\/]/)) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (base.length > 1) base.pop();
    } else base.push(part);
  }
  return base.join(sep);
}

/** Path of `target` relative to the folder containing `fromFile`, using forward slashes. */
export function relativePath(fromFile: string, target: string): string {
  const a = dirname(fromFile).split(/[\\/]/);
  const b = target.split(/[\\/]/);
  let i = 0;
  while (i < a.length && i < b.length && a[i]!.toLowerCase() === b[i]!.toLowerCase()) i++;
  if (i === 0) return target.replace(/\\/g, "/");
  const ups = a.length - i;
  return [...Array(ups).fill(".."), ...b.slice(i)].join("/") || basename(target);
}

/** Replaces the extension, e.g. ("a/b.md", "html") -> "a/b.html". */
export function withExtension(path: string, ext: string): string {
  const dir = dirname(path);
  const name = stem(path) + "." + ext;
  return dir ? join(dir, name) : name;
}

export function samePath(a: string, b: string): boolean {
  return a.replace(/\//g, "\\").toLowerCase() === b.replace(/\//g, "\\").toLowerCase();
}
