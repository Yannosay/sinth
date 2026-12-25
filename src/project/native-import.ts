// TypeScript would turn a plain import() into require(), which cannot load the bundle.
// eslint-disable-next-line no-new-func
export const nativeImport = new Function("url", "return import(url)") as (url: string) => Promise<Record<string, unknown>>;
