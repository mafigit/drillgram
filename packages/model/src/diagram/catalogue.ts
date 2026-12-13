import {
  awsDataLakeExample,
  awsServerlessExample,
  awsThreeTierExample,
  gcpAnalyticsExample,
  gcpCloudRunExample,
  gcpGkeExample,
} from './cloudExamples'
import { EXAMPLE_EDITION, bookshopExample } from './examples'
import type { Workspace } from './workspace'

/** The kinds of drawing the catalogue has examples of. */
export const EXAMPLE_GROUPS = ['C4', 'AWS', 'Google Cloud'] as const
export type ExampleGroup = (typeof EXAMPLE_GROUPS)[number]

/**
 * An example of the catalogue (J90): a whole set of diagrams to build on. `edition` is the one a
 * change log keeps when it loads it (`exampleLoaded`); an edition only ever adds at the end, so
 * that the changes after it name the views and connections it gave out (see `EXAMPLE_EDITION`).
 */
export interface Example {
  /** What a change log and an agent name it by. Never changes. */
  id: string
  group: ExampleGroup
  name: string
  /** What it shows, in a sentence. */
  about: string
  /** What it shows in a few words, for a tile on Home that has two short lines for it (J164). */
  brief: string
  edition: number
  build(edition: number): Workspace
  /** The names of its views of the Overview, the first one first. */
  views(ws: Workspace): string[]
}

/** The views of the Overview by name: "Structure", then those added to it. */
function overviewViews(ws: Workspace): string[] {
  return ['Structure', ...ws.views.flatMap((view) => (view.scope === undefined && view.name !== undefined ? [view.name] : []))]
}

export const EXAMPLES: readonly Example[] = [
  {
    id: 'bookshop',
    group: 'C4',
    name: 'Bookshop',
    about: 'A made-up online bookshop in every C4 diagram: the landscape, containers, components, a flow and a deployment.',
    brief: 'An online bookshop, in every C4 diagram',
    edition: EXAMPLE_EDITION,
    build: bookshopExample,
    views: overviewViews,
  },
  {
    id: 'aws-three-tier',
    group: 'AWS',
    name: 'Three-tier web app',
    about: 'A web app on ECS behind a load balancer, in two Availability Zones with their subnets, RDS and ElastiCache.',
    brief: 'ECS, a load balancer and RDS in two zones',
    edition: 1,
    build: awsThreeTierExample,
    views: overviewViews,
  },
  {
    id: 'aws-serverless',
    group: 'AWS',
    name: 'Serverless API',
    about: 'An order API with API Gateway, Lambda and DynamoDB, sign-in by Cognito and events through EventBridge and SQS.',
    brief: 'API Gateway, Lambda, DynamoDB and events',
    edition: 1,
    build: awsServerlessExample,
    views: overviewViews,
  },
  {
    id: 'aws-data-lake',
    group: 'AWS',
    name: 'Data lake',
    about: 'Click events through Kinesis into S3, cleaned by Glue, governed by Lake Formation and queried with Athena.',
    brief: 'Kinesis, S3, Glue and Athena',
    edition: 1,
    build: awsDataLakeExample,
    views: overviewViews,
  },
  {
    id: 'gcp-cloud-run',
    group: 'Google Cloud',
    name: 'Web app on Cloud Run',
    about: 'Cloud Run behind a global load balancer with Cloud CDN, Cloud SQL and Memorystore in a VPC network, jobs over Pub/Sub.',
    brief: 'Cloud Run, Cloud SQL and Memorystore',
    edition: 1,
    build: gcpCloudRunExample,
    views: overviewViews,
  },
  {
    id: 'gcp-gke',
    group: 'Google Cloud',
    name: 'Microservices on GKE',
    about: 'Services in two namespaces of a GKE cluster, in a subnet of a VPC network, with Cloud SQL, Memorystore and Pub/Sub.',
    brief: 'Services in a GKE cluster, with Pub/Sub',
    edition: 1,
    build: gcpGkeExample,
    views: overviewViews,
  },
  {
    id: 'gcp-analytics',
    group: 'Google Cloud',
    name: 'Analytics pipeline',
    about: 'Events over Pub/Sub, streamed by Dataflow into BigQuery, models run by Composer, dashboards in Looker Studio.',
    brief: 'Pub/Sub, Dataflow, BigQuery and Looker',
    edition: 1,
    build: gcpAnalyticsExample,
    views: overviewViews,
  },
]

/** The example with that id. */
export function exampleNamed(id: string): Example | undefined {
  return EXAMPLES.find((example) => example.id === id)
}

/**
 * The workspace of an example, in an edition; without an id the bookshop, as a change log has
 * it from before the catalogue. Undefined for an id the catalogue does not know.
 */
export function exampleWorkspace(id: string | undefined, edition?: number): Workspace | undefined {
  const example = exampleNamed(id ?? 'bookshop')
  return example?.build(edition ?? example.edition)
}
