import { Builder } from './examples'
import { ROOT_VIEW_ID } from './workspace'
import type { GroupStyle } from './model'
import type { Point, Workspace } from './workspace'

// The examples of the catalogue drawn as AWS and Google Cloud draw their architectures (J90):
// each service is a box with the shape Icon and the cloud's own icon (J76), in that cloud's
// frames inside each other (J77, J79), on the Overview; a flow of the Overview (J13) tells what
// happens along the connections. Made-up systems, with services and names the clouds use.
//
// The places are chosen by hand, for frames inside frames: each frame takes `GROUP_FRAME` at the
// sides and 40 above its cards, so a card 5 frames deep stands 200 below the top of the outermost
// one. Cards stand 320 apart across and 300 down, which leaves room for the frames between them.

const L = ROOT_VIEW_ID

/** A builder for one cloud's drawing: services with icons, people, plain boxes, frames by style. */
class CloudDrawing extends Builder {
  /** A service of the cloud: its icon large, its name under it. */
  service(name: string, icon: string, at: Point, description: string): string {
    return this.add(L, 'box', name, at, { description, shape: 'icon', icons: [icon] })
  }

  person(name: string, at: Point, description: string): string {
    return this.add(L, 'person', name, at, { description })
  }

  /** Something outside the cloud that is no person: a plain box. */
  outside(name: string, at: Point, description: string): string {
    return this.add(L, 'box', name, at, { description })
  }

  /** A frame of the cloud on the Overview, around cards and the frames that hold only them. */
  zone(name: string, style: GroupStyle, objectIds: string[]): void {
    this.frame(L, objectIds, name, '', style)
  }

  /** A flow of the Overview, with its cards where they stand on it. */
  flow(name: string, places: [string, Point][]): string {
    const id = this.view(L, name, true)
    for (const [object, at] of places) this.show(id, object, at)
    return id
  }
}

/**
 * A web shop on Amazon ECS behind an Application Load Balancer, in two Availability Zones of a
 * VPC, each with a public subnet, a subnet for the app and one for the data: RDS with a standby
 * and ElastiCache with a replica. CloudFront in front, with the static files in S3.
 */
export function awsThreeTierExample(): Workspace {
  const b = new CloudDrawing()
  const customer = b.person('Customer', { x: 1100, y: 40 }, 'Buys in the web shop with a browser.')
  const dns = b.service('Route 53', 'aws-amazon-route-53', { x: 80, y: 320 }, 'Answers for the shop\'s domain name.')
  const cdn = b.service('CloudFront', 'aws-amazon-cloudfront', { x: 80, y: 620 }, 'Serves the shop from the edge, close to each customer.')
  const assets = b.service('S3 static files', 'aws-amazon-simple-storage-service', { x: 420, y: 620 }, 'Keeps the images, styles and scripts of the shop.')
  const images = b.service('ECR images', 'aws-amazon-elastic-container-registry', { x: 420, y: 920 }, 'Keeps the container images of the web app.')
  const watch = b.service('CloudWatch', 'aws-amazon-cloudwatch', { x: 420, y: 1220 }, 'Collects the logs and metrics and raises alarms.')
  const alb = b.service('Application Load Balancer', 'aws-res-elastic-load-balancing-application-load-balancer', { x: 1260, y: 320 }, 'Spreads the requests over the tasks in both zones.')
  const natA = b.service('NAT gateway (a)', 'aws-res-amazon-vpc-nat-gateway', { x: 760, y: 560 }, 'Lets the tasks of zone a reach the internet.')
  const natB = b.service('NAT gateway (b)', 'aws-res-amazon-vpc-nat-gateway', { x: 1440, y: 560 }, 'Lets the tasks of zone b reach the internet.')
  const webA = b.service('ECS web tasks (a)', 'aws-aws-fargate', { x: 760, y: 860 }, 'The web app on Fargate in zone a.')
  const webB = b.service('ECS web tasks (b)', 'aws-aws-fargate', { x: 1440, y: 860 }, 'The web app on Fargate in zone b.')
  const db = b.service('RDS primary', 'aws-amazon-rds', { x: 760, y: 1160 }, 'PostgreSQL: products, customers and orders.')
  const standby = b.service('RDS standby', 'aws-amazon-rds', { x: 1440, y: 1160 }, 'Takes over when the primary fails.')
  const cache = b.service('ElastiCache primary', 'aws-amazon-elasticache', { x: 1080, y: 1160 }, 'Redis: sessions and baskets.')
  const replica = b.service('ElastiCache replica', 'aws-amazon-elasticache', { x: 1760, y: 1160 }, 'A copy of the cache in the other zone.')

  const lookup = b.link(L, customer, dns, 'Looks up the shop\'s address in', 'DNS')
  const opens = b.link(L, customer, cdn, 'Opens the shop through', 'HTTPS')
  b.link(L, cdn, assets, 'Gets images and scripts from', 'HTTPS')
  const forwards = b.link(L, cdn, alb, 'Forwards page and API requests to', 'HTTPS')
  const toA = b.link(L, alb, webA, 'Spreads requests over', 'HTTP')
  b.link(L, alb, webB, 'Spreads requests over', 'HTTP')
  const readsA = b.link(L, webA, db, 'Reads from and writes to', 'SQL')
  b.link(L, webB, db, 'Reads from and writes to', 'SQL')
  const sessionA = b.link(L, webA, cache, 'Keeps sessions in', 'RESP')
  b.link(L, webB, cache, 'Keeps sessions in', 'RESP')
  b.link(L, db, standby, 'Copies every write to', 'Synchronous replication')
  b.link(L, cache, replica, 'Copies to', 'Asynchronous replication')
  b.link(L, webA, natA, 'Calls the payment provider through', 'HTTPS')
  b.link(L, webB, natB, 'Calls the payment provider through', 'HTTPS')
  b.link(L, webA, images, 'Pulls its image from', 'HTTPS')
  b.link(L, webB, images, 'Pulls its image from', 'HTTPS')
  b.link(L, webA, watch, 'Sends logs and metrics to', 'HTTPS')
  b.link(L, webB, watch, 'Sends logs and metrics to', 'HTTPS')

  b.zone('Public subnet a', 'awsPublicSubnet', [natA])
  b.zone('App subnet a', 'awsPrivateSubnet', [webA])
  b.zone('Data subnet a', 'awsPrivateSubnet', [db, cache])
  b.zone('eu-central-1a', 'awsAvailabilityZone', [natA, webA, db, cache])
  b.zone('Public subnet b', 'awsPublicSubnet', [natB])
  b.zone('App subnet b', 'awsPrivateSubnet', [webB])
  b.zone('Data subnet b', 'awsPrivateSubnet', [standby, replica])
  b.zone('eu-central-1b', 'awsAvailabilityZone', [natB, webB, standby, replica])
  b.zone('shop-vpc', 'awsVpc', [alb, natA, webA, db, cache, natB, webB, standby, replica])
  b.zone('eu-central-1', 'awsRegion', [assets, images, watch, alb, natA, webA, db, cache, natB, webB, standby, replica])
  b.zone('AWS Cloud', 'awsCloud', [dns, cdn, assets, images, watch, alb, natA, webA, db, cache, natB, webB, standby, replica])

  const flow = b.flow('Page request', [
    [customer, { x: 40, y: 40 }],
    [dns, { x: 380, y: 40 }],
    [cdn, { x: 40, y: 330 }],
    [alb, { x: 380, y: 330 }],
    [webA, { x: 720, y: 330 }],
    [cache, { x: 720, y: 620 }],
    [db, { x: 1060, y: 330 }],
  ])
  b.step(flow, lookup, 'Looks up the shop\'s address', { technology: 'DNS' })
  b.step(flow, opens, 'Asks for a page', { technology: 'HTTPS' })
  b.step(flow, forwards, 'Forwards the request', { technology: 'HTTPS' })
  b.step(flow, toA, 'Hands it to a task', { technology: 'HTTP' })
  b.step(flow, sessionA, 'Reads the session', { technology: 'RESP' })
  b.step(flow, readsA, 'Reads the products', { technology: 'SQL' })
  b.step(flow, opens, 'Returns the page', { reverse: true })
  return b.workspace
}

/**
 * An order API without servers: a single-page app from S3 through CloudFront, sign-in with
 * Cognito, API Gateway and Lambda in front of DynamoDB, and the orders carried on through
 * EventBridge and SQS to a second function that sends the confirmation with SES.
 */
export function awsServerlessExample(): Workspace {
  const b = new CloudDrawing()
  const user = b.person('User', { x: 740, y: 40 }, 'Orders with the web app in a browser.')
  const cdn = b.service('CloudFront', 'aws-amazon-cloudfront', { x: 80, y: 340 }, 'Serves the web app from the edge.')
  const site = b.service('S3 web app', 'aws-amazon-simple-storage-service', { x: 420, y: 340 }, 'Keeps the files of the single-page app.')
  const api = b.service('API Gateway', 'aws-amazon-api-gateway', { x: 740, y: 340 }, 'The HTTP API of the orders.')
  const cognito = b.service('Cognito', 'aws-amazon-cognito', { x: 1060, y: 340 }, 'Signs users in and gives out their tokens.')
  const place = b.service('Orders function', 'aws-aws-lambda', { x: 740, y: 640 }, 'Lambda: checks and stores a new order.')
  const table = b.service('Orders table', 'aws-amazon-dynamodb', { x: 1060, y: 640 }, 'DynamoDB: every order and its status.')
  const bus = b.service('Event bus', 'aws-amazon-eventbridge', { x: 1380, y: 640 }, 'EventBridge: routes the events of the orders.')
  const queue = b.service('Order queue', 'aws-amazon-simple-queue-service', { x: 1380, y: 940 }, 'SQS: holds the orders until they are fulfilled.')
  const fulfil = b.service('Fulfilment function', 'aws-aws-lambda', { x: 1060, y: 940 }, 'Lambda: fulfils an order and says so.')
  const mail = b.service('SES', 'aws-amazon-simple-email-service', { x: 740, y: 940 }, 'Sends the confirmation e-mails.')

  b.link(L, user, cdn, 'Opens the app through', 'HTTPS')
  b.link(L, cdn, site, 'Gets the app from', 'HTTPS')
  b.link(L, user, cognito, 'Signs in with', 'OAuth 2.0')
  const sends = b.link(L, user, api, 'Sends orders to', 'HTTPS/JSON')
  const checks = b.link(L, api, cognito, 'Checks tokens with', 'JWT')
  const invokes = b.link(L, api, place, 'Invokes')
  const stores = b.link(L, place, table, 'Stores orders in', 'AWS SDK')
  const publishes = b.link(L, place, bus, 'Publishes OrderPlaced to', 'AWS SDK')
  const routes = b.link(L, bus, queue, 'Routes order events to')
  const triggers = b.link(L, queue, fulfil, 'Triggers')
  b.link(L, fulfil, table, 'Updates the status in', 'AWS SDK')
  const confirms = b.link(L, fulfil, mail, 'Sends confirmations through', 'AWS SDK')

  b.zone('eu-west-1', 'awsRegion', [site, api, cognito, place, table, bus, queue, fulfil, mail])
  b.zone('AWS Cloud', 'awsCloud', [cdn, site, api, cognito, place, table, bus, queue, fulfil, mail])

  const flow = b.flow('Place an order', [
    [user, { x: 40, y: 40 }],
    [api, { x: 380, y: 40 }],
    [cognito, { x: 720, y: 40 }],
    [table, { x: 40, y: 330 }],
    [place, { x: 380, y: 330 }],
    [bus, { x: 720, y: 330 }],
    [mail, { x: 40, y: 620 }],
    [fulfil, { x: 380, y: 620 }],
    [queue, { x: 720, y: 620 }],
  ])
  b.step(flow, sends, 'Sends the order', { technology: 'HTTPS/JSON' })
  b.step(flow, checks, 'Checks the token', { technology: 'JWT' })
  b.step(flow, invokes, 'Invokes the function')
  b.step(flow, stores, 'Stores the order')
  b.step(flow, publishes, 'Publishes OrderPlaced')
  b.step(flow, routes, 'Routes the event')
  b.step(flow, triggers, 'Starts the fulfilment')
  b.step(flow, confirms, 'Sends the confirmation')
  return b.workspace
}

/**
 * A data lake for click events: Kinesis and Firehose bring them into a raw zone in S3, Glue
 * cleans them into a curated zone and keeps the tables in its catalogue, Lake Formation says
 * who may read them, Athena queries them and Managed Grafana shows the dashboards.
 */
export function awsDataLakeExample(): Workspace {
  const b = new CloudDrawing()
  const apps = b.outside('Apps and devices', { x: 80, y: 340 }, 'The web shop and the mobile apps, which send what users click.')
  const analyst = b.person('Analyst', { x: 80, y: 640 }, 'Reads the dashboards and asks new questions.')
  const stream = b.service('Kinesis stream', 'aws-amazon-kinesis-data-streams', { x: 420, y: 340 }, 'Takes in the click events as they come.')
  const firehose = b.service('Firehose', 'aws-amazon-data-firehose', { x: 740, y: 340 }, 'Collects the events into files every few minutes.')
  const raw = b.service('S3 raw zone', 'aws-amazon-simple-storage-service', { x: 1060, y: 340 }, 'The events as they came, partitioned by hour.')
  const etl = b.service('Glue ETL jobs', 'aws-aws-glue', { x: 1380, y: 340 }, 'Clean, join and deduplicate the events.')
  const grafana = b.service('Managed Grafana', 'aws-amazon-managed-grafana', { x: 420, y: 640 }, 'The dashboards of the analysts.')
  const athena = b.service('Athena', 'aws-amazon-athena', { x: 740, y: 640 }, 'Answers SQL over the files in S3.')
  const catalog = b.service('Glue Data Catalog', 'aws-res-aws-glue-data-catalog', { x: 1060, y: 640 }, 'Knows the tables and where their files are.')
  const curated = b.service('S3 curated zone', 'aws-amazon-simple-storage-service', { x: 1380, y: 640 }, 'Clean tables, ready to query.')
  const governance = b.service('Lake Formation', 'aws-aws-lake-formation', { x: 1060, y: 940 }, 'Says who may read which tables and columns.')

  const sendsClicks = b.link(L, apps, stream, 'Send click events to', 'HTTPS')
  const feeds = b.link(L, stream, firehose, 'Feeds')
  const writesRaw = b.link(L, firehose, raw, 'Writes batches to', 'Parquet')
  const readsRaw = b.link(L, etl, raw, 'Reads raw events from')
  const writesClean = b.link(L, etl, curated, 'Writes clean tables to', 'Parquet')
  b.link(L, etl, catalog, 'Registers tables in')
  b.link(L, athena, catalog, 'Looks up tables in')
  const queries = b.link(L, athena, curated, 'Queries', 'SQL')
  const asks = b.link(L, grafana, athena, 'Runs queries through', 'SQL')
  const reads = b.link(L, analyst, grafana, 'Reads dashboards in', 'HTTPS')
  b.link(L, governance, catalog, 'Grants access to tables in')

  b.zone('us-east-1', 'awsRegion', [stream, firehose, raw, etl, grafana, athena, catalog, curated, governance])
  b.zone('AWS Cloud', 'awsCloud', [stream, firehose, raw, etl, grafana, athena, catalog, curated, governance])

  const flow = b.flow('Click to dashboard', [
    [apps, { x: 40, y: 40 }],
    [stream, { x: 380, y: 40 }],
    [firehose, { x: 720, y: 40 }],
    [raw, { x: 1060, y: 40 }],
    [etl, { x: 1060, y: 330 }],
    [curated, { x: 720, y: 330 }],
    [athena, { x: 380, y: 330 }],
    [grafana, { x: 380, y: 620 }],
    [analyst, { x: 40, y: 620 }],
  ])
  b.step(flow, sendsClicks, 'Sends a click event', { technology: 'HTTPS' })
  b.step(flow, feeds, 'Passes it on')
  b.step(flow, writesRaw, 'Writes it in a batch', { technology: 'Parquet' })
  b.step(flow, readsRaw, 'Reads the new batch')
  b.step(flow, writesClean, 'Writes the clean rows', { technology: 'Parquet' })
  b.step(flow, reads, 'Opens a dashboard')
  b.step(flow, asks, 'Runs its queries', { technology: 'SQL' })
  b.step(flow, queries, 'Reads the rows', { technology: 'SQL' })
  return b.workspace
}

/**
 * A web app on Cloud Run behind a global load balancer with Cloud CDN, with Cloud SQL and
 * Memorystore in a VPC network, jobs over Pub/Sub to a second service, and its secrets in
 * Secret Manager.
 */
export function gcpCloudRunExample(): Workspace {
  const b = new CloudDrawing()
  const user = b.person('User', { x: 440, y: 40 }, 'Uses the web app in a browser.')
  const lb = b.service('Cloud Load Balancing', 'gcp-cloud-load-balancing', { x: 80, y: 340 }, 'One global address for the app, with its certificate.')
  const cdn = b.service('Cloud CDN', 'gcp-cloud-cdn', { x: 80, y: 640 }, 'Caches what the app serves, close to the users.')
  const assets = b.service('Cloud Storage assets', 'gcp-cloud-storage', { x: 80, y: 940 }, 'Keeps the images, styles and scripts.')
  const web = b.service('Cloud Run web', 'gcp-cloud-run', { x: 440, y: 400 }, 'The web app, as many instances as it needs.')
  const worker = b.service('Cloud Run worker', 'gcp-cloud-run', { x: 760, y: 400 }, 'Does the slow work: reports, exports, e-mails.')
  const sql = b.service('Cloud SQL', 'gcp-cloud-sql', { x: 440, y: 760 }, 'PostgreSQL: the app\'s data, on a private address.')
  const memory = b.service('Memorystore', 'gcp-memorystore', { x: 760, y: 760 }, 'Redis: sessions and caches.')
  const jobs = b.service('Pub/Sub jobs', 'gcp-pubsub', { x: 1100, y: 400 }, 'Carries the jobs from the web app to the worker.')
  const secrets = b.service('Secret Manager', 'gcp-secret-manager', { x: 1100, y: 760 }, 'Keeps the database password and the API keys.')

  const asks = b.link(L, user, lb, 'Opens the app through', 'HTTPS')
  const caches = b.link(L, lb, cdn, 'Caches responses in')
  b.link(L, lb, assets, 'Serves images and scripts from', 'HTTPS')
  const forwards = b.link(L, lb, web, 'Forwards requests to', 'HTTPS')
  const reads = b.link(L, web, sql, 'Reads from and writes to', 'SQL')
  const session = b.link(L, web, memory, 'Keeps sessions in', 'RESP')
  const queues = b.link(L, web, jobs, 'Publishes jobs to', 'gRPC')
  const pushes = b.link(L, jobs, worker, 'Pushes jobs to', 'HTTPS')
  b.link(L, worker, sql, 'Writes results to', 'SQL')
  b.link(L, web, secrets, 'Reads the database password from', 'gRPC')

  b.zone('private-subnet', 'gcpSubnet', [sql, memory])
  b.zone('shop-vpc', 'gcpVpc', [sql, memory])
  b.zone('europe-west3', 'gcpRegion', [web, worker, sql, memory])
  b.zone('shop-prod', 'gcpProject', [lb, cdn, assets, web, worker, sql, memory, jobs, secrets])

  const flow = b.flow('Page request', [
    [user, { x: 40, y: 40 }],
    [lb, { x: 380, y: 40 }],
    [cdn, { x: 720, y: 40 }],
    [memory, { x: 40, y: 330 }],
    [web, { x: 380, y: 330 }],
    [jobs, { x: 720, y: 330 }],
    [sql, { x: 380, y: 620 }],
    [worker, { x: 720, y: 620 }],
  ])
  b.step(flow, asks, 'Asks for a page', { technology: 'HTTPS' })
  b.step(flow, caches, 'Looks for a cached copy')
  b.step(flow, forwards, 'Forwards the request', { technology: 'HTTPS' })
  b.step(flow, session, 'Reads the session', { technology: 'RESP' })
  b.step(flow, reads, 'Reads the data', { technology: 'SQL' })
  b.step(flow, queues, 'Queues a job', { technology: 'gRPC' })
  b.step(flow, pushes, 'Pushes the job', { technology: 'HTTPS' })
  return b.workspace
}

/**
 * A shop of microservices on GKE: a cluster in a subnet of a VPC network, its services in two
 * namespaces, behind a load balancer; Cloud SQL and Memorystore in the region, the order events
 * on Pub/Sub, the images built by Cloud Build into Artifact Registry.
 */
export function gcpGkeExample(): Workspace {
  const b = new CloudDrawing()
  const user = b.person('User', { x: 480, y: 40 }, 'Shops in a browser.')
  const lb = b.service('Cloud Load Balancing', 'gcp-cloud-load-balancing', { x: 80, y: 440 }, 'The Ingress of the cluster: one global address.')
  const registry = b.service('Artifact Registry', 'gcp-artifact-registry', { x: 80, y: 740 }, 'Keeps the container images of the services.')
  const build = b.service('Cloud Build', 'gcp-cloud-build', { x: 80, y: 1040 }, 'Builds and tests every change.')
  const frontend = b.service('frontend', 'gcp-google-kubernetes-engine', { x: 480, y: 520 }, 'Deployment: renders the shop\'s pages.')
  const catalog = b.service('catalog', 'gcp-google-kubernetes-engine', { x: 800, y: 520 }, 'Deployment: lists and searches the products.')
  const cart = b.service('cart', 'gcp-google-kubernetes-engine', { x: 1120, y: 520 }, 'Deployment: keeps the baskets.')
  const checkout = b.service('checkout', 'gcp-google-kubernetes-engine', { x: 480, y: 820 }, 'Deployment: turns a basket into an order.')
  const payment = b.service('payment', 'gcp-google-kubernetes-engine', { x: 800, y: 820 }, 'Deployment: charges the card.')
  const sql = b.service('Cloud SQL', 'gcp-cloud-sql', { x: 1500, y: 520 }, 'PostgreSQL: products, orders and payments.')
  const memory = b.service('Memorystore', 'gcp-memorystore', { x: 1500, y: 820 }, 'Redis: the baskets.')
  const events = b.service('Pub/Sub orders', 'gcp-pubsub', { x: 1840, y: 670 }, 'Carries the events of the orders to whoever needs them.')

  const buys = b.link(L, user, lb, 'Opens the shop through', 'HTTPS')
  const forwards = b.link(L, lb, frontend, 'Forwards requests to', 'HTTPS')
  b.link(L, frontend, catalog, 'Lists products with', 'gRPC')
  b.link(L, frontend, cart, 'Keeps baskets with', 'gRPC')
  const places = b.link(L, frontend, checkout, 'Places orders with', 'gRPC')
  const charges = b.link(L, checkout, payment, 'Charges cards with', 'gRPC')
  const empties = b.link(L, checkout, cart, 'Empties the basket in', 'gRPC')
  b.link(L, catalog, sql, 'Reads products from', 'SQL')
  b.link(L, cart, memory, 'Keeps baskets in', 'RESP')
  const records = b.link(L, payment, sql, 'Records payments in', 'SQL')
  const publishes = b.link(L, checkout, events, 'Publishes OrderPlaced to', 'gRPC')
  b.link(L, build, registry, 'Pushes images to', 'HTTPS')

  b.zone('shop', 'k8sNamespace', [frontend, catalog, cart])
  b.zone('payments', 'k8sNamespace', [checkout, payment])
  b.zone('shop-cluster', 'k8sCluster', [frontend, catalog, cart, checkout, payment])
  b.zone('gke-subnet', 'gcpSubnet', [frontend, catalog, cart, checkout, payment])
  b.zone('shop-vpc', 'gcpVpc', [frontend, catalog, cart, checkout, payment])
  b.zone('europe-west1', 'gcpRegion', [frontend, catalog, cart, checkout, payment, sql, memory])
  b.zone('shop-prod', 'gcpProject', [lb, registry, build, frontend, catalog, cart, checkout, payment, sql, memory, events])

  const flow = b.flow('Checkout', [
    [user, { x: 40, y: 40 }],
    [lb, { x: 380, y: 40 }],
    [frontend, { x: 720, y: 40 }],
    [payment, { x: 380, y: 330 }],
    [checkout, { x: 720, y: 330 }],
    [cart, { x: 1060, y: 330 }],
    [sql, { x: 380, y: 620 }],
    [events, { x: 720, y: 620 }],
  ])
  b.step(flow, buys, 'Presses Buy', { technology: 'HTTPS' })
  b.step(flow, forwards, 'Forwards the request', { technology: 'HTTPS' })
  b.step(flow, places, 'Places the order', { technology: 'gRPC' })
  b.step(flow, charges, 'Charges the card', { technology: 'gRPC' })
  b.step(flow, records, 'Records the payment', { technology: 'SQL' })
  b.step(flow, empties, 'Empties the basket', { technology: 'gRPC' })
  b.step(flow, publishes, 'Publishes OrderPlaced', { technology: 'gRPC' })
  return b.workspace
}

/**
 * An analytics pipeline: events over Pub/Sub, streamed by Dataflow into BigQuery and archived in
 * Cloud Storage, models run daily by Cloud Composer, forecasts trained in Vertex AI, the tables
 * described in Data Catalog, and the dashboards in Looker Studio.
 */
export function gcpAnalyticsExample(): Workspace {
  const b = new CloudDrawing()
  const apps = b.outside('Apps and devices', { x: 80, y: 340 }, 'The web shop and the mobile apps, which send what users do.')
  const analyst = b.person('Analyst', { x: 1700, y: 340 }, 'Reads the dashboards and the forecasts.')
  const events = b.service('Pub/Sub events', 'gcp-pubsub', { x: 420, y: 340 }, 'Takes in the events as they come.')
  const dataflow = b.service('Dataflow', 'gcp-dataflow', { x: 740, y: 340 }, 'A streaming pipeline: cleans the events and adds to them.')
  const bigquery = b.service('BigQuery', 'gcp-bigquery', { x: 1060, y: 340 }, 'The warehouse: every event and the models made of them.')
  const archive = b.service('Cloud Storage archive', 'gcp-cloud-storage', { x: 740, y: 640 }, 'Keeps the raw events for years, cheaply.')
  const composer = b.service('Cloud Composer', 'gcp-cloud-composer', { x: 1060, y: 640 }, 'Airflow: runs the daily models in order.')
  const vertex = b.service('Vertex AI', 'gcp-vertexai', { x: 1060, y: 940 }, 'Trains the sales forecasts.')
  const looker = b.service('Looker Studio', 'gcp-data-studio', { x: 1380, y: 340 }, 'The dashboards.')
  const tables = b.service('Data Catalog', 'gcp-data-catalog', { x: 1380, y: 640 }, 'Says what each table holds and who owns it.')

  const sends = b.link(L, apps, events, 'Send events to', 'HTTPS')
  const pulls = b.link(L, dataflow, events, 'Reads events from', 'gRPC')
  const streams = b.link(L, dataflow, bigquery, 'Streams rows into', 'Storage Write API')
  const archives = b.link(L, dataflow, archive, 'Archives raw events in', 'Avro')
  b.link(L, composer, bigquery, 'Runs the daily models in', 'SQL')
  b.link(L, vertex, bigquery, 'Trains forecasts on', 'SQL')
  const queries = b.link(L, looker, bigquery, 'Queries', 'SQL')
  const opens = b.link(L, analyst, looker, 'Reads dashboards in', 'HTTPS')
  b.link(L, tables, bigquery, 'Lists the tables of')
  b.link(L, analyst, tables, 'Finds tables in', 'HTTPS')

  b.zone('europe-west4', 'gcpRegion', [dataflow, bigquery, archive, composer, vertex])
  b.zone('analytics-prod', 'gcpProject', [events, dataflow, bigquery, archive, composer, vertex, looker, tables])

  const flow = b.flow('Event to dashboard', [
    [apps, { x: 40, y: 40 }],
    [events, { x: 380, y: 40 }],
    [dataflow, { x: 720, y: 40 }],
    [archive, { x: 1060, y: 40 }],
    [analyst, { x: 40, y: 330 }],
    [looker, { x: 380, y: 330 }],
    [bigquery, { x: 720, y: 330 }],
  ])
  b.step(flow, sends, 'Sends an event', { technology: 'HTTPS' })
  b.step(flow, pulls, 'Pulls the event', { technology: 'gRPC' })
  b.step(flow, streams, 'Streams the row')
  b.step(flow, archives, 'Archives the event', { technology: 'Avro' })
  b.step(flow, opens, 'Opens a dashboard', { technology: 'HTTPS' })
  b.step(flow, queries, 'Runs its queries', { technology: 'SQL' })
  return b.workspace
}
