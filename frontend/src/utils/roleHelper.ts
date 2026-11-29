import { UserRole } from '../types';

export const ALL_RBAC_ROLES: UserRole[] = [
  'Guest',
  'Member',
  'GithubDeveloper',
  'Moderator',
  'Admin',
];

export function resolveUserRole(
  roles?: string[] | string | null,
  fallback: UserRole = 'Member'
): UserRole {
  const list = Array.isArray(roles) ? roles : roles ? [roles] : [];
  const normalized = list.map((r) => String(r).toLowerCase());

  if (normalized.includes('admin')) return 'Admin';
  if (normalized.includes('moderator')) return 'Moderator';
  if (normalized.includes('githubdeveloper')) return 'GithubDeveloper';
  if (normalized.includes('member') || normalized.includes('user')) return 'Member';
  if (normalized.includes('guest')) return 'Guest';
  return fallback;
}

export function getRoleLabel(role: UserRole | string): string {
  switch (role) {
    case 'Admin':
      return 'Quản trị viên';
    case 'Moderator':
      return 'Điều phối viên';
    case 'GithubDeveloper':
      return 'GitHub Developer';
    case 'Member':
      return 'Thành viên';
    case 'Guest':
      return 'Khách vãng lai';
    default:
      return role;
  }
}
