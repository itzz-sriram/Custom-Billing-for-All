import { ApiError } from "@/lib/errors";
import type { Actor } from "@/lib/actor";

export function requirePermission(actor: Pick<Actor, "permissions">, permission: string): void {
  if (!actor.permissions.includes(permission)) {
    throw new ApiError("FORBIDDEN", `Missing permission: ${permission}`, { permission });
  }
}

export function requireModule(actor: Pick<Actor, "modules">, moduleCode: string): void {
  if (!actor.modules.includes(moduleCode)) {
    throw new ApiError("MODULE_DISABLED", `Module '${moduleCode}' is not enabled for this business`, {
      module: moduleCode,
    });
  }
}

export function hasModule(actor: Pick<Actor, "modules">, moduleCode: string): boolean {
  return actor.modules.includes(moduleCode);
}

export function requirePlatformAdmin(user: { isPlatformAdmin: boolean }): void {
  if (!user.isPlatformAdmin) {
    throw new ApiError("FORBIDDEN", "Platform administrators only");
  }
}
