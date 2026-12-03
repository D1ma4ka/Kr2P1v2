import {ApiError} from '../http/errors.js';

export const roles = ['super_admin', 'administrator', 'moderator', 'content_manager', 'analyst'] as const;
export type AdminRole = typeof roles[number];
export type AdminPrincipal = {id: string; login: string; role: AdminRole};

export const sectionIds = [
  'overview', 'analytics', 'users', 'catalog', 'breweries', 'venues', 'reports', 'corrections', 'proposals',
  'events', 'badges', 'pets', 'status', 'maintenance', 'advanced', 'audit', 'team', 'wallet', 'settings', 'announcements', 'support', 'help',
] as const;
export type SectionId = typeof sectionIds[number];

const sections: Record<AdminRole, readonly SectionId[]> = {
  super_admin: sectionIds,
  administrator: ['overview','analytics','users','catalog','breweries','venues','reports','corrections','proposals','events','badges','pets','status','announcements','support','help'],
  moderator: ['overview','users','catalog','breweries','venues','reports','corrections','proposals','status'],
  content_manager: ['overview','catalog','breweries','venues','events','badges','pets','status'],
  analyst: ['overview','analytics','status'],
};

export const navigation = (role: AdminRole) => sections[role];
export function requireSection(actor: AdminPrincipal, section: SectionId) {
  if (!navigation(actor.role).includes(section))
    throw new ApiError(403, 'FORBIDDEN', 'У вашей роли нет доступа к этому разделу');
}
