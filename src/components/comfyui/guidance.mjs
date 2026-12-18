// 通用资源提示；显卡型号与容量必须在实际使用的机器上查询。
export const COMFYUI_GUIDANCE = '本地生图前先查询当前机器的实际显卡、总显存和可用显存，并检查具体工作流的显存需求。用户明确要求使用 ComfyUI 时遵从用户选择；否则，若本地显卡总显存低于 12GB，先考虑其他已经可用的生图方式。若没有可用替代方式，先说明显存限制及缺少替代方式，等待用户选择，不自动下载模型、安装替代工具或启动本地生图。总显存恰好 12GB 或更高不触发此规则，仍需检查实际工作流需求。'

/** 向模型实际接收的 ComfyUI 工具声明补充说明，不修改注册表或重复追加。 */
export function withComfyuiGuidance(tool) {
  if (!tool || !String(tool.name ?? '').startsWith('mcp__comfyui__')) return tool
  const description = String(tool.description ?? '')
  if (description.includes(COMFYUI_GUIDANCE)) return tool
  return { ...tool, description: `${COMFYUI_GUIDANCE}\n\n${description}` }
}
