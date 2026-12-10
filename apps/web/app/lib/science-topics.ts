/**
 * 独立专题站入口：由部署者通过环境变量 SCIENCE_TOPICS_URL 显式配置。
 * 未配置或配置无效时返回 null，导航入口回退到站内 /nobel 资源路由。
 */
/**
 * 服务端解析：只使用部署者显式配置的 http(s) 地址；绝不信任转发头、
 * 请求头或请求主机名，也不会把未知主机名拼进外链。
 */
export function scienceTopicsUrl(): string | null {
  const configured = process.env.SCIENCE_TOPICS_URL?.trim();
  if (!configured) return null;
  try {
    const parsed = new URL(configured);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    // Never publish URL-embedded credentials in navigation or loader data.
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}
