import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import { normalizeImageProvider } from "@shared/imageProvider";

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

// PM2/SSH 部署时 process.cwd() 可能不是项目根目录，所以这里补读源码态与 dist 态的 .env。
dotenv.config();
dotenv.config({ path: path.resolve(moduleDir, "../../.env") });
dotenv.config({ path: path.resolve(moduleDir, "../.env") });

export const ENV = {
  appId: process.env.VITE_APP_ID ?? "",
  cookieSecret: process.env.JWT_SECRET ?? "",
  databaseUrl: process.env.DATABASE_URL ?? "",
  oAuthServerUrl: process.env.OAUTH_SERVER_URL ?? "",
  ownerOpenId: process.env.OWNER_OPEN_ID ?? "",
  isProduction: process.env.NODE_ENV === "production",

  // ── 大模型相关配置 ──
  forgeApiUrl: process.env.BUILT_IN_FORGE_API_URL ?? "", // 大模型 API 地址（OpenAI 兼容格式）
  forgeApiKey: process.env.BUILT_IN_FORGE_API_KEY ?? "", // 大模型 API 密钥
  llmModel: process.env.LLM_MODEL ?? "gemini-2.5-flash", // 默认使用的模型名称
  llmTextOnly302Model: process.env.LLM_TEXT_ONLY_302_MODEL ?? "", // 纯文字恢复通道，显式使用 API302_KEY/BASE_URL；图片/文件沿用原模型
  llmSupportsImage: process.env.LLM_SUPPORTS_IMAGE === "true", // 模型是否支持图片输入
  llmSupportsResponseFormat:
    process.env.LLM_SUPPORTS_RESPONSE_FORMAT !== "false", // 模型是否支持 structured output
  // 豆包语音新版控制台共用 API Key。仅配置 Key 不能证明 TTS/复刻权限；
  // 下列 entitlement/policy 开关必须由控制台与合同事实分别确认后显式开启。
  doubaoSpeechApiKey: process.env.DOUBAO_SPEECH_API_KEY ?? "",
  doubaoSpeechNextApiKey: process.env.DOUBAO_SPEECH_API_KEY_NEXT ?? "",
  doubaoSpeechActiveKeySlot:
    process.env.DOUBAO_SPEECH_ACTIVE_KEY_SLOT ?? "primary",
  doubaoSpeechPrimaryCredentialStatus:
    process.env.DOUBAO_SPEECH_PRIMARY_CREDENTIAL_STATUS ?? "unverified",
  doubaoSpeechNextCredentialStatus:
    process.env.DOUBAO_SPEECH_NEXT_CREDENTIAL_STATUS ?? "unverified",
  doubaoTtsEntitlementVerified:
    process.env.DOUBAO_TTS_ENTITLEMENT_VERIFIED === "true",
  doubaoVoiceCloneEntitlementVerified:
    process.env.DOUBAO_VOICE_CLONE_ENTITLEMENT_VERIFIED === "true",
  doubaoTtsResourceId: process.env.DOUBAO_TTS_RESOURCE_ID ?? "",
  doubaoVoiceCloneResourceId: process.env.DOUBAO_VOICE_CLONE_RESOURCE_ID ?? "",
  doubaoSpeechContractVersion: process.env.DOUBAO_SPEECH_CONTRACT_VERSION ?? "",
  doubaoSpeechPriceVersion: process.env.DOUBAO_SPEECH_PRICE_VERSION ?? "",
  doubaoOfficialVoiceAllowlistJson:
    process.env.DOUBAO_OFFICIAL_VOICE_ALLOWLIST_JSON ?? "",
  doubaoSpeechPreviewModes: process.env.DOUBAO_SPEECH_PREVIEW_MODES ?? "",
  doubaoVoiceClonePolicyVerified:
    process.env.DOUBAO_VOICE_CLONE_POLICY_VERIFIED === "true",
  doubaoSpeechPolicyRegion: process.env.DOUBAO_SPEECH_POLICY_REGION ?? "",
  doubaoSpeechRetentionPolicyVersion:
    process.env.DOUBAO_SPEECH_RETENTION_POLICY_VERSION ?? "",
  doubaoVoiceCloneProviderTrainingUse:
    process.env.DOUBAO_VOICE_CLONE_PROVIDER_TRAINING_USE ?? "unverified",
  doubaoVoiceCloneSampleRetention:
    process.env.DOUBAO_VOICE_CLONE_SAMPLE_RETENTION ?? "unverified",
  doubaoVoiceCloneDeletionMode:
    process.env.DOUBAO_VOICE_CLONE_DELETION_MODE ?? "unverified",
  doubaoVoiceCloneDeletionSla:
    process.env.DOUBAO_VOICE_CLONE_DELETION_SLA ?? "",
  doubaoVoiceCloneDsarSupported:
    process.env.DOUBAO_VOICE_CLONE_DSAR_SUPPORTED === "true",
  voiceTranscriptionFallbackModel:
    process.env.VOICE_TRANSCRIPTION_FALLBACK_MODEL ?? "gpt-4o-mini-transcribe", // 豆包资源权限异常时临时回退的 302 转写模型
  scriptStructureAgentApiUrl: process.env.SCRIPT_STRUCTURE_AGENT_API_URL ?? "", // 剧本/台词 Agent API 地址（可选）
  scriptStructureAgentApiKey: process.env.SCRIPT_STRUCTURE_AGENT_API_KEY ?? "", // 剧本/台词 Agent API Key（可选，不填则复用默认通道）
  scriptStructureAgentModel: process.env.SCRIPT_STRUCTURE_AGENT_MODEL ?? "", // 剧本/台词 Agent 模型（可选）

  // ── DROP ZONE 聊天 Agent 专用配置 ──
  // 阿里云 OSS：给供应商用的「公网可匿名拉取」参考图托管点。
  // MJ 的 --oref/--sref 必须是公网 URL，由 MJ 服务端自己去拉。
  // 不配置时回落到原来的 storagePut（BUILT_IN_FORGE_API_URL）。
  ossRegion: process.env.OSS_REGION ?? "", // 例：oss-cn-hangzhou
  ossBucket: process.env.OSS_BUCKET ?? "",
  ossAccessKeyId: process.env.OSS_ACCESS_KEY_ID ?? "",
  ossAccessKeySecret: process.env.OSS_ACCESS_KEY_SECRET ?? "",
  ossPublicBaseUrl: process.env.OSS_PUBLIC_BASE_URL ?? "", // 可选：自定义域名
  dropZoneApiUrl: process.env.DROP_ZONE_API_URL ?? "", // 聊天 Agent 单独的 API 地址（可选，不填则用 forgeApiUrl）
  dropZoneModel: process.env.DROP_ZONE_MODEL ?? "", // 聊天 Agent 单独的模型（可选）

  // ── 视觉分析 Agent 专用配置 ──
  visionApiUrl: process.env.VISION_API_URL ?? "", // 视觉模型 API 地址（可选，不填则复用 DROP_ZONE/forge）
  visionModel: process.env.VISION_MODEL ?? "", // 视觉模型名称（可选，不填则复用 DROP_ZONE/LLM）

  // ── 老黄历 API 配置 ──
  huangliProvider: process.env.HUANGLI_PROVIDER ?? "", // tianapi / jisu，默认由 key 推断
  huangliApiKey: process.env.HUANGLI_API_KEY ?? "", // 通用老黄历 API Key
  tianapiKey: process.env.TIANAPI_KEY ?? "", // 天行数据 Key（可选，优先于通用 key）
  jisuapiAppKey: process.env.JISUAPI_APPKEY ?? "", // 极速数据 AppKey（可选，优先于通用 key）
  huangliApiBaseUrl: process.env.HUANGLI_API_BASE_URL ?? "", // 测试或私有代理覆盖
  huangliTimeoutMs: process.env.HUANGLI_TIMEOUT_MS ?? "5000",

  // ── 流派库 ──
  styleLibraryDir: process.env.STYLE_LIBRARY_DIR ?? "", // 流派库 entries 目录覆盖（默认 docs/style-library/entries，相对 cwd）

  // ── 生成图本地资产库 ──
  // 所有端口/工作树共享的同一个绝对目录；空值回退 <cwd>/.webdev/images。
  // 图片字节落在这里，对外只暴露同源稳定路由 /api/images/<file>。
  localImageDir: process.env.NODE_ENV === "development" && process.env.DT_ISOLATED_PREVIEW === "1" && process.env.LOCAL_PERSIST_PATH
    ? path.join(path.dirname(path.resolve(process.env.LOCAL_PERSIST_PATH)), "images")
    : process.env.LOCAL_IMAGE_DIR ?? "",

  // ── fal.ai 图片生成 ──
  falApiKey: process.env.FAL_KEY ?? "", // fal.ai API Key

  // ── 302.ai 图片生成（不填 API Key 时自动回退 fal）──
  imageProviderDefault: normalizeImageProvider(
    process.env.IMAGE_PROVIDER_DEFAULT,
    "midjourney"
  ), // 默认出图 provider：fal / gpt-image / midjourney（产品主力 = MJ Turbo，没配时默认走 MJ）
  api302Key: process.env.API302_KEY ?? process.env.IMAGE_302_API_KEY ?? "", // 302.ai API Key，图片生成专用；不写进代码
  api302BaseUrl:
    process.env.API302_BASE_URL ??
    process.env.IMAGE_302_BASE_URL ??
    "https://api.302.ai", // 302.ai 网关地址
  viduApiKey: process.env.VIDU_API_KEY ?? "", // 可选：Vidu 官方开放平台 API Key（直连 /ent/v2/start-end2video）
  viduBaseUrl: process.env.VIDU_BASE_URL ?? "https://api.vidu.cn", // 可选：Vidu 官方接口域名
  // ── Kling（可灵）官方直连视频生成（默认国内北京站，可由 KLING_BASE_URL 覆盖）──
  klingApiKey: process.env.KLING_API_KEY ?? "",
  klingBaseUrl: process.env.KLING_BASE_URL ?? "https://api-beijing.klingai.com",
  image302GptModel: process.env.IMAGE_302_GPT_MODEL ?? "gpt-image-1.5", // GPT-image 模型，按 302 控制台可用模型填写
  image302GptSize: process.env.IMAGE_302_GPT_SIZE ?? "1024x1024", // GPT-image 默认尺寸
  image302GptQuality: process.env.IMAGE_302_GPT_QUALITY ?? "high", // GPT-image 默认质量
  image302MjAuthHeader: process.env.IMAGE_302_MJ_AUTH_HEADER ?? "bearer", // Midjourney 鉴权：bearer 或 mj-api-secret
  image302DraftModel: process.env.IMAGE_302_DRAFT_MODEL ?? "flux-schnell", // 双轨出图的快轨模型（302 /302/submit/<model>，5-10s 草稿小样）
  image302DraftTimeoutMs: process.env.IMAGE_302_DRAFT_TIMEOUT_MS ?? "60000", // 草稿轨走短任务，但给跨境网络和队列留足一分钟预算
  image302MjPollMs: process.env.IMAGE_302_MJ_POLL_MS ?? "2000", // Midjourney 轮询间隔（出完尽快发现，省平均 ~2s）
  image302MjSubmitTimeoutMs:
    process.env.IMAGE_302_MJ_SUBMIT_TIMEOUT_MS ?? "90000", // Midjourney submit 单次请求上限（区别于任务轮询总时长）
  image302MjTimeoutMs: process.env.IMAGE_302_MJ_TIMEOUT_MS ?? "180000", // Midjourney 总等待上限

  // ── 302.ai 图生视频（复用 API302_KEY；模型/路径按 302 控制台实际能力配置）──
  video302Model: process.env.VIDEO_302_MODEL ?? "",
  video302SubmitPath: process.env.VIDEO_302_SUBMIT_PATH ?? "",
  video302PollPath: process.env.VIDEO_302_POLL_PATH ?? "",
  video302ImageField: process.env.VIDEO_302_IMAGE_FIELD ?? "",
  video302Motion: process.env.VIDEO_302_MOTION ?? "low",
  video302PollMs: process.env.VIDEO_302_POLL_MS ?? "3000",
  video302TimeoutMs: process.env.VIDEO_302_TIMEOUT_MS ?? "300000",
  videoPrompt302Model:
    process.env.VIDEO_PROMPT_302_MODEL ?? "gpt-5.4-nano-2026-03-17",
  videoPrompt302TimeoutMs: process.env.VIDEO_PROMPT_302_TIMEOUT_MS ?? "30000",
  publishingVideoStoryboard302TimeoutMs:
    process.env.PUBLISHING_VIDEO_STORYBOARD_302_TIMEOUT_MS ?? "90000",
  tts302Provider: process.env.TTS_302_PROVIDER ?? "openai",
  tts302Voice: process.env.TTS_302_VOICE ?? "alloy",
  tts302TimeoutMs: process.env.TTS_302_TIMEOUT_MS ?? "60000",
  audio302MusicModel: process.env.AUDIO_302_MUSIC_MODEL ?? "music_v1",
  audio302SoundModel:
    process.env.AUDIO_302_SOUND_MODEL ?? "eleven_text_to_sound_v2",
  audio302TimeoutMs: process.env.AUDIO_302_TIMEOUT_MS ?? "180000",
  imagePrompt302Model:
    process.env.IMAGE_PROMPT_302_MODEL ?? "gpt-5.4-nano-2026-03-17",
  imagePrompt302TimeoutMs: process.env.IMAGE_PROMPT_302_TIMEOUT_MS ?? "30000",

  // ── OpenAI Next 文本/多模态算力分流（只承接 OpenAI 兼容 chat/completions）──
  // 配置 Key 后，兼容的文本与视觉分析任务优先走此通道；媒体生成、语音和转写仍留在 302。
  openaiNextApiKey: process.env.OPENAI_NEXT_API_KEY ?? "",
  openaiNextBaseUrl:
    process.env.OPENAI_NEXT_BASE_URL ?? "https://api.openai-next.com",
  openaiNextTextModel: process.env.OPENAI_NEXT_TEXT_MODEL ?? "gpt-5.6-terra",
  openaiNextEmotionModel:
    process.env.OPENAI_NEXT_EMOTION_MODEL ?? "deepseek-v3.2",
  openaiNextVisionModel:
    process.env.OPENAI_NEXT_VISION_MODEL ?? "qwen3-vl-plus",
  // Palette analysis may use a cheaper model and isolated preview credentials.
  framePaletteNextApiKey: process.env.FRAME_PALETTE_NEXT_API_KEY ?? "",
  framePaletteNextBaseUrl: process.env.FRAME_PALETTE_NEXT_BASE_URL ?? "",
  framePaletteNextModel: process.env.FRAME_PALETTE_NEXT_MODEL ?? "gemini-2.5-flash",
  // 登录欢迎页访客回信独立档位：与通用故事 Agent 和登录后每日回信分开，
  // 也不复用任何身份认证配置——模型不参与邀请码、会话或权限决策。
  openaiNextLoginGuestModel:
    process.env.OPENAI_NEXT_LOGIN_GUEST_MODEL ??
    process.env.OPENAI_NEXT_LOGIN_MODEL ??
    "deepseek-v4-flash",

  // ── 302.ai 今日回信（复用 API302_KEY；黄历事实仍由天行数据提供）──
  emotion302Model: process.env.EMOTION_302_MODEL ?? "deepseek-v3.2",
  emotion302TimeoutMs: process.env.EMOTION_302_TIMEOUT_MS ?? "30000",

  // ── 302.ai 视觉分析（不填模型或 Key 时回退原视觉通道）──
  vision302ApiKey:
    process.env.VISION_302_API_KEY ?? process.env.API302_KEY ?? "", // 302.ai 视觉模型 API Key
  vision302BaseUrl:
    process.env.VISION_302_BASE_URL ??
    process.env.API302_BASE_URL ??
    "https://api.302.ai", // 302.ai 视觉网关地址
  vision302Model: process.env.VISION_302_MODEL ?? "", // 302.ai 视觉模型，如 gemini-3-pro-preview

  // ── Google OAuth ──
  googleAuthProvider: process.env.GOOGLE_AUTH_PROVIDER ?? "",
  googleClientId: process.env.GOOGLE_CLIENT_ID ?? "", // Google OAuth Client ID
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "", // Google OAuth Client Secret
  supabaseAuthUrl: process.env.SUPABASE_AUTH_URL ?? "",
  supabaseAuthPublishableKey: process.env.SUPABASE_AUTH_PUBLISHABLE_KEY ?? "",
  // Google 首次登录默认仍要求邮箱已领取邀请；只有显式 false 才开放注册。
  googleInviteRequired: process.env.GOOGLE_INVITE_REQUIRED !== "false",
  appOrigin: process.env.APP_ORIGIN ?? "", // 应用 origin（如 https://example.com）
  cspMediaOrigins: process.env.CSP_MEDIA_ORIGINS ?? "", // 生产图片/音视频 HTTPS origin 白名单

  // ── Email OTP（Resend）──
  resendApiKey: process.env.RESEND_API_KEY ?? "", // Resend API Key（用于发送 OTP 邮件）
  // 验证码摘要的独立 secret。6 位码只有 100 万种可能，裸摘要泄库后一秒就能枚举完，
  // 所以摘要必须是带 secret 的 HMAC。版本号用于轮换 secret（旧摘要随之失效）。
  otpDigestSecret: process.env.OTP_DIGEST_SECRET ?? "",
  otpDigestSecretVersion: Number(process.env.OTP_DIGEST_SECRET_VERSION ?? "1"),
  // 是否允许把「历史 users 表里的同邮箱账号」自动认作同一身份。
  // U3 的邮箱冲突报告完成、映射经人工批准之前保持 false：宁可让这类邮箱登不进去，
  // 也不能自动把某个历史账号的全部故事交给一个刚验证邮箱的人。
  accountAutoIdentityResolution:
    process.env.ACCOUNT_AUTO_IDENTITY_RESOLUTION === "true",
  resendFromEmail: process.env.RESEND_FROM_EMAIL ?? "noreply@drinking-time.com", // 发件人地址
  // 当前行对话上下文：默认关闭，只改变用户发起聊天时附带的文字，不新增模型调用。
  lineContextChatEnabled: process.env.LINE_CONTEXT_CHAT_ENABLED === "true",
  betaInviteRequired: process.env.BETA_INVITE_REQUIRED !== "false", // 内测期默认要求邀请码；设为 false 才开放自由注册
};
