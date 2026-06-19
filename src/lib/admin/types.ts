import type { Permissao } from "@/lib/auth/permission-types";

export type AccessProfile = {
  id: string;
  name: string;
  description: string;
  permissions: Permissao[];
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
};

export type ManagedUser = {
  id: string;
  name: string;
  email: string;
  login: string;
  profileId: string;
  active: boolean;
  adSync: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  updatedAt: string;
};
