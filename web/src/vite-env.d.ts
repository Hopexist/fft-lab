/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Set by .github/workflows/deploy.yml; the header link is hidden when it is missing. */
  readonly VITE_REPO_URL?: string;
}
