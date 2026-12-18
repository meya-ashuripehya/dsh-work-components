/** Read only the selected scope's registry; never retry a scoped failure globally. */
export function toolCatalog(tools, scope) {
  if (typeof tools?.getAll === 'function') return Array.from(tools.getAll(scope))
  if (typeof tools?.schemas === 'function') {
    try {
      const schemas = tools.schemas(scope)
      if (Array.isArray(schemas) && schemas.length) return schemas
    } catch { /* Older hosts may expose definitions through view instead. */ }
  }
  const visible = tools?.view?.(scope)?.visible
  return visible && typeof visible.values === 'function' ? Array.from(visible.values()) : []
}
