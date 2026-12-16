import { getUser, type User } from '@netlify/identity';

const ID_PATTERN = /^[A-Za-z0-9._-]{8,64}$/;

export type NetlifyAccount = {
  id: string;
  name: string;
  email?: string;
  picture?: string;
};

/**
 * Read the currently authenticated Netlify Identity user from the incoming
 * function request (via the `nf_jwt` cookie or Identity context) and normalize
 * the fields we store for display. Returns undefined when no user is signed in
 * or the user id does not match the expected shape.
 */
export async function readNetlifyIdentity(
  fetchUser: () => Promise<User | null> = getUser,
): Promise<NetlifyAccount | undefined> {
  const user = await fetchUser();
  if (!user || typeof user.id !== 'string' || !ID_PATTERN.test(user.id)) return undefined;

  const trimmedEmail = typeof user.email === 'string' ? user.email.trim() : '';
  const email = trimmedEmail && trimmedEmail.length <= 120 ? trimmedEmail : undefined;
  const rawName = typeof user.name === 'string' && user.name.trim()
    ? user.name.trim()
    : email?.split('@')[0] ?? 'Netlify Player';
  const name = rawName.slice(0, 60);
  const picture = typeof user.pictureUrl === 'string' && /^https:\/\/\S+$/.test(user.pictureUrl) && user.pictureUrl.length <= 512
    ? user.pictureUrl
    : undefined;

  return {
    id: user.id,
    name,
    ...(email ? { email } : {}),
    ...(picture ? { picture } : {}),
  };
}
