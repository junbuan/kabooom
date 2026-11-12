/// <reference path="../.astro/types.d.ts" />

declare namespace App {
  interface Locals {
    /** Who is signed in; set by src/middleware.ts on every page and action. */
    user: import('./lib/session').SessionUser | null;
    /** Set when the session could not be loaded, so the error page does not try again. */
    sessionFailed?: boolean;
  }
}
