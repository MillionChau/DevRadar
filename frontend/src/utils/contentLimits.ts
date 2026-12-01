/**
 * Giới hạn độ dài nội dung bài viết — đồng bộ với backend
 * services/CommunityService/src/Community.Application/Common/Helpers/ContentLimits.cs
 */
export const POST_CONTENT_MAX_LENGTH = 50_000;

/** Độ dài nội dung thực gửi lên API: "# <title>\n\n<content>" */
export const getPostFullLength = (title: string, content: string): number =>
  `# ${title.trim()}\n\n${content.trim()}`.length;
