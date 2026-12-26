export type Scenario = 'before' | 'after' | 'replace' | 'retain'
export type Build = 'A' | 'B'

export interface DeploymentOptions {
  /** Directory for release A. Paths are relative to the process working directory. */
  from: string
  /** Directory for release B. Both builds must have their own index.html. */
  to: string
  /** Default: replace. The before and after baselines stay on A and B respectively. */
  scenario?: Scenario
  /** Serve the build beneath this path. Default: /. */
  basePath?: string
  /** Use index.html for extensionless document requests. Default: false. */
  spa?: boolean
  /** Port on 127.0.0.1. Use 0 (default) for an isolated OS-assigned port. */
  port?: number
  /** Cache lifetime in seconds for non-HTML assets. Default: 0 (no-store). */
  assetMaxAge?: number
}

export interface RequestEvent {
  type: 'request'
  atMs: number
  method: 'GET' | 'HEAD'
  path: string
  build: Build
  phase: 'before' | 'after'
  document: boolean
  status: number | null
  source: Build | null
  outcome: 'served' | 'spa' | 'retained' | 'removed' | 'missing' | 'pending' | 'error' | 'aborted'
}

export interface SwapEvent {
  type: 'swap'
  atMs: number
  from: Build
  to: Build
}

export interface DeploymentReport {
  scenario: Scenario
  swapped: boolean
  activeBuild: Build
  /** Requests for old, removed assets that returned 404. */
  removed: string[]
  /** Requests satisfied from A after switching to B in retain mode. */
  retained: string[]
  /** Other 404 responses inside the mount. */
  missing: string[]
  events: (RequestEvent | SwapEvent)[]
}

export interface Deployment {
  readonly origin: string
  readonly url: string
  readonly activeBuild: Build
  /** Switch once, without navigating or reloading the page. */
  swap(): Promise<void>
  /** A copy of the server timeline, including requests still in flight. */
  report(): DeploymentReport
  /** Release the listening socket and all connections. Safe to call more than once. */
  close(): Promise<void>
}

export function createDeployment(options: DeploymentOptions): Promise<Deployment>
