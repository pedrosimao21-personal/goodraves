/** The one address of an artist's page. The name in it is only for people; the id decides. */
export function artistPath(id: string, name: string): string {
  return `/artist/${id}/${encodeURIComponent(name)}`
}

export function festivalPath(id: string): string {
  return `/festival/${id}`
}
