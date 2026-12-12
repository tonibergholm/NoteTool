export const base = import.meta.env.BASE_URL
export const appPath = (path: string) => base + path.replace(/^\//, '')
export const hosted = base !== '/' && !document.getElementById('choir-edition')
export async function localFetch(path: string, options?: RequestInit) {
  const response = await fetch(appPath(path), options)
  if (hosted && response.status === 401 && path !== '/api/login') location.reload()
  return response
}
