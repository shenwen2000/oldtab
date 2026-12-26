import type {
  Fixtures, PlaywrightTestArgs, PlaywrightTestOptions, PlaywrightWorkerArgs,
  PlaywrightWorkerOptions, TestType
} from '@playwright/test'
import type { DeploymentOptions, Deployment } from './index.cjs'

export { expect } from '@playwright/test'
export type { DeploymentOptions, Deployment, DeploymentReport, Scenario } from './index.cjs'

export interface OldTabFixtures {
  oldtab: DeploymentOptions | undefined
  deploy: Deployment
}

type TestArgs = PlaywrightTestArgs & PlaywrightTestOptions
type WorkerArgs = PlaywrightWorkerArgs & PlaywrightWorkerOptions

export const oldtabFixtures: Fixtures<OldTabFixtures, {}, TestArgs, WorkerArgs>
export const test: TestType<TestArgs & OldTabFixtures, WorkerArgs>
