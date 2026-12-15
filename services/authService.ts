import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import { DB_TEAM_CODES, USER_ROLES } from '../constants';
import type {
  DbTeamCode,
  ProfileRow,
  RegistrationMetadata,
  SelfRegistrationRole,
  UserRole
} from '../types';
import { getSupabaseClient, isSupabaseConfigured, supabase } from './supabase';

export interface SignUpInput {
  email: string;
  password: string;
  fullName: string;
  requestedRole: SelfRegistrationRole;
  requestedTeam: DbTeamCode | null;
}

export interface AuthorizationSnapshot {
  profile: ProfileRow | null;
  authorizedRole: UserRole | null;
  authorizedTeam: DbTeamCode | null;
}

const VALID_SELF_REGISTRATION_ROLES: readonly SelfRegistrationRole[] = [
  'resident',
  'specialist',
  'consultant'
];

const getRedirectUrl = (): string | undefined => {
  if (typeof window === 'undefined') return undefined;
  return window.location.origin;
};

export const isValidUserRole = (value: unknown): value is UserRole =>
  typeof value === 'string' && (USER_ROLES as readonly string[]).includes(value);

export const isValidDbTeamCode = (value: unknown): value is DbTeamCode =>
  typeof value === 'string' && (DB_TEAM_CODES as readonly string[]).includes(value);

export const isEmailVerified = (user: User | null | undefined): boolean =>
  Boolean(user?.email_confirmed_at);

export const formatRoleLabel = (role: UserRole | string | null | undefined): string => {
  switch (role) {
    case 'mega_admin':
      return 'Mega Admin';
    case 'admin':
      return 'Admin';
    case 'consultant':
      return 'Consultant';
    case 'specialist':
      return 'Specialist';
    case 'resident':
      return 'Resident';
    default:
      return 'Unassigned';
  }
};

export const authService = {
  async getSession(): Promise<Session | null> {
    if (!isSupabaseConfigured || !supabase) {
      return null;
    }

    const { data, error } = await supabase.auth.getSession();
    if (error) {
      throw new Error(error.message);
    }
    return data.session;
  },

  onAuthStateChange(
    callback: (event: AuthChangeEvent, session: Session | null) => void
  ): { unsubscribe: () => void } {
    if (!isSupabaseConfigured || !supabase) {
      return { unsubscribe: () => {} };
    }

    const { data } = supabase.auth.onAuthStateChange(callback);
    return {
      unsubscribe: () => data.subscription.unsubscribe()
    };
  },

  async signIn(email: string, password: string): Promise<{ session: Session | null; user: User | null }> {
    const client = getSupabaseClient();
    const { data, error } = await client.auth.signInWithPassword({
      email: email.trim(),
      password
    });

    if (error) {
      throw new Error(error.message);
    }

    return {
      session: data.session,
      user: data.user
    };
  },

  async signUp(input: SignUpInput): Promise<{
    user: User | null;
    session: Session | null;
    needsEmailVerification: boolean;
  }> {
    const client = getSupabaseClient();
    const trimmedName = input.fullName.trim();
    const trimmedEmail = input.email.trim();

    if (!trimmedName) {
      throw new Error('Full name is required.');
    }

    if (!VALID_SELF_REGISTRATION_ROLES.includes(input.requestedRole)) {
      throw new Error('Selected role is not permitted for self-registration.');
    }

    let metadata: RegistrationMetadata;
    if (input.requestedRole === 'consultant') {
      if (!input.requestedTeam || !isValidDbTeamCode(input.requestedTeam)) {
        throw new Error('Please select your CTU team.');
      }
      metadata = {
        full_name: trimmedName,
        requested_role: 'consultant',
        requested_team: input.requestedTeam
      };
    } else {
      metadata = {
        full_name: trimmedName,
        requested_role: input.requestedRole,
        requested_team: null
      };
    }

    const { data, error } = await client.auth.signUp({
      email: trimmedEmail,
      password: input.password,
      options: {
        data: metadata,
        emailRedirectTo: getRedirectUrl()
      }
    });

    if (error) {
      throw new Error(error.message);
    }

    const needsEmailVerification = !data.session || !isEmailVerified(data.user);

    return {
      user: data.user,
      session: data.session,
      needsEmailVerification
    };
  },

  async resendVerificationEmail(email: string): Promise<void> {
    const client = getSupabaseClient();
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      throw new Error('Email address is required to resend verification.');
    }

    const { error } = await client.auth.resend({
      type: 'signup',
      email: trimmedEmail,
      options: {
        emailRedirectTo: getRedirectUrl()
      }
    });

    if (error) {
      throw new Error(error.message);
    }
  },

  async requestPasswordReset(email: string): Promise<void> {
    const client = getSupabaseClient();
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      throw new Error('Please enter your email address.');
    }

    const { error } = await client.auth.resetPasswordForEmail(trimmedEmail, {
      redirectTo: getRedirectUrl()
    });

    if (error) {
      throw new Error(error.message);
    }
  },

  async updatePassword(newPassword: string): Promise<void> {
    const client = getSupabaseClient();
    const { error } = await client.auth.updateUser({
      password: newPassword
    });

    if (error) {
      throw new Error(error.message);
    }
  },

  async signOut(): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      return;
    }

    const { error } = await supabase.auth.signOut();
    if (error) {
      throw new Error(error.message);
    }
  },

  async getProfile(userId: string): Promise<ProfileRow | null> {
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    return data;
  },

  async getCurrentUserRole(): Promise<UserRole | null> {
    const client = getSupabaseClient();
    const { data, error } = await client.rpc('current_user_role');

    if (error) {
      throw new Error(error.message);
    }

    return isValidUserRole(data) ? data : null;
  },

  async getCurrentConsultantTeam(): Promise<DbTeamCode | null> {
    const client = getSupabaseClient();
    const { data, error } = await client.rpc('current_consultant_team');

    if (error) {
      throw new Error(error.message);
    }

    return isValidDbTeamCode(data) ? data : null;
  },

  async fetchAuthorizationSnapshot(userId: string): Promise<AuthorizationSnapshot> {
    const [profile, authorizedRole, authorizedTeam] = await Promise.all([
      authService.getProfile(userId),
      authService.getCurrentUserRole(),
      authService.getCurrentConsultantTeam()
    ]);

    return {
      profile,
      authorizedRole,
      authorizedTeam
    };
  }
};
