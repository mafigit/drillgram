import { CARD, CARD_GAP, ENCLOSING_FRAME, FRAME, ROOT_VIEW_ID, enclosingOf, findObjects, frameOfView, holdsCard, isVagueLabel, openView, ownOf } from '@drillgram/model'
import type { BoxShape, ElementKind, LineStyle, ObjectMatch, Plan, Point, Size, UmlConnection, UmlElement, View, Workspace } from '@drillgram/model'

// The example of the C4 course (Tutorial 6/11): Bike Share, a made-up city bike-sharing company
// with no name of its own, and its Ride Platform. Everything here is ours: the names, the
// descriptions and the labels were written for Drillgram.
//
// This is the course's whole answer as data: every box with its words and the place of its card,
// every line, and the pieces each module builds (`MODEL_BY_MODULE`). The modules' solutions take
// what they need from here, so a box is called the same in every module, and its card stands at
// the same place in every checkpoint. Seeds (the faults a fix step starts from) are in seeds.ts.

/** A box of the example. */
export interface BoxSpec {
  kind: ElementKind
  name: string
  description: string
  technology?: string
  external?: true
  shape?: BoxShape
  /** A deployment node's count of instances (J84). */
  instances?: string
  uml?: UmlElement
  /** The size of its card where it is made, when its text needs more room than a card has. */
  size?: Size
  /** The box it stands in, by its key in `BOXES`; none: it stands inside no box. */
  in?: string
  /** The added view of the Overview it is made on (a deployment environment), by its name; none: the Overview. Only for a box that stands inside none. */
  on?: string
  /** Where its card stands on the view it is made on: the Overview's, `on`, or the view inside `in`. */
  at: Point
}

// The grid of every view: columns 340 apart, rows 300 apart, as the examples of the catalogue.
const col = (n: number) => 40 + 340 * n
const row = (n: number) => 40 + 300 * n
/** The place of a card in the grid, by column and row from 0. */
export const at = (c: number, r: number): Point => ({ x: col(c), y: row(r) })
/** The card of a class: its name, attributes and operations need more room than a box. */
const CLASS: Size = { width: 280, height: 170 }

/** What a development and a live environment are called: the names of their views. */
export const DEVELOPMENT = 'Development'
export const LIVE = 'Live'

export const BOXES = {
  // People.
  rider: { kind: 'person', name: 'Rider', description: 'Rents a bike with the app, rides it across town and leaves it at any station.', external: true, at: at(2, 0) },
  fleetTechnician: { kind: 'person', name: 'Fleet Technician', description: 'Repairs bikes and moves them between stations.', at: at(0, 1) },
  supportAgent: { kind: 'person', name: 'Support Agent', description: 'Helps riders on the phone and gives refunds.', at: at(3, 1) },
  taxAdviser: { kind: 'person', name: 'Tax Adviser', description: "Works for an outside firm: files Bike Share's tax returns from the books kept in Finance.", external: true, at: { x: col(4), y: 1300 } },

  // Bike Share's own software systems.
  ridePlatform: { kind: 'softwareSystem', name: 'Ride Platform', description: 'Lets riders find, unlock, ride and pay for a bike.', at: at(2, 2) },
  fleetManagement: { kind: 'softwareSystem', name: 'Fleet Management', description: 'Plans repairs and the moving of bikes between stations.', at: at(0, 2) },
  bikeTelemetry: { kind: 'softwareSystem', name: 'Bike Telemetry', description: 'Collects the battery level and position each bike reports.', at: at(0, 3) },
  finance: { kind: 'softwareSystem', name: 'Finance', description: 'A bought accounting package: books takings, refunds and vendor bills.', at: at(4, 2) },
  supportDesk: { kind: 'softwareSystem', name: 'Support Desk', description: 'Keeps every rider question until it is answered.', at: at(3, 3) },

  // Systems of others.
  journeyPlanner: { kind: 'softwareSystem', name: 'Journey Planner', description: "The city's trip planner: shows free bikes beside buses and trains.", external: true, at: at(0, 0) },
  paymentProvider: { kind: 'softwareSystem', name: 'Payment Provider', description: 'Takes card and wallet payments, as a service Bike Share rents.', external: true, at: { x: col(1), y: 1300 } },
  mapService: { kind: 'softwareSystem', name: 'Map Service', description: 'Serves street maps and cycling routes.', external: true, at: { x: col(2), y: 1300 } },
  pushSms: { kind: 'softwareSystem', name: 'Push & SMS Service', description: 'Delivers push messages and text messages to phones.', external: true, at: { x: col(3), y: 1300 } },

  // The containers of Ride Platform.
  riderApp: { kind: 'container', name: 'Rider App', in: 'ridePlatform', technology: 'Kotlin Multiplatform', description: 'Mobile app: finds a free bike, unlocks it and shows the ride.', at: at(0, 0) },
  opsConsole: { kind: 'container', name: 'Ops Console', in: 'ridePlatform', technology: 'Vue', description: 'Single-page app for staff: bikes, stations, trips and refunds.', at: at(2, 0) },
  rideApi: { kind: 'container', name: 'Ride API', in: 'ridePlatform', technology: 'Go', description: 'Rents bikes out, prices rides and takes the payments.', at: at(1, 1) },
  lockGateway: { kind: 'container', name: 'Lock Gateway', in: 'ridePlatform', technology: 'Go, MQTT', description: 'The one way in and out for the locks: passes on commands and their state.', at: at(3, 1) },
  tripArchive: { kind: 'container', name: 'Trip Archive', in: 'ridePlatform', technology: 'Object storage bucket, Parquet', shape: 'bucket', description: 'Keeps every finished trip for reports, one file a day.', at: at(0, 2) },
  rideStore: { kind: 'container', name: 'Ride Store', in: 'ridePlatform', technology: 'PostgreSQL schema', shape: 'cylinder', description: 'Riders, bikes, stations and trips.', at: at(1, 2) },
  lockEvents: { kind: 'container', name: 'lock-events', in: 'ridePlatform', technology: 'MQTT topic', shape: 'queue', description: 'Carries unlock requests to the locks and what they answer.', at: at(2, 2) },
  smartLock: { kind: 'container', name: 'Smart Lock', in: 'ridePlatform', technology: 'Embedded C', description: 'The firmware in the lock of each bike: opens on command and says when it is shut.', at: at(3, 3) },

  // The components of the Ride API, in ports and adapters: handlers outside, the rules inside.
  rideHandlers: { kind: 'component', name: 'Ride Handlers', in: 'rideApi', technology: 'Go package', description: 'Takes the requests of the apps and answers them.', at: at(2, 0) },
  accounts: { kind: 'component', name: 'Accounts', in: 'rideApi', technology: 'Go package', description: 'Knows riders, their cards and whether they may ride.', at: at(0, 1) },
  unlockService: { kind: 'component', name: 'Unlock Service', in: 'rideApi', technology: 'Go package', description: 'Starts a ride: books the bike and asks its lock to open.', at: at(1, 1) },
  pricing: { kind: 'component', name: 'Pricing', in: 'rideApi', technology: 'Go package', description: 'Works out what a ride costs under the tariff the rider chose.', at: at(2, 1) },
  paymentAdapter: { kind: 'component', name: 'Payment Adapter', in: 'rideApi', technology: 'Go package', description: 'Turns a price into a charge at the Payment Provider.', at: at(3, 1) },
  auditLog: { kind: 'component', name: 'Audit Log', in: 'rideApi', technology: 'Go package', description: 'Writes down who changed what, for every part that changes money or bikes.', at: at(2, 2) },
  notifier: { kind: 'component', name: 'Notifier', in: 'rideApi', technology: 'Go package', description: 'Sends receipts and alerts to riders.', at: at(4, 1) },

  // Code inside Pricing: a pattern for others to copy (strategy).
  tariff: {
    kind: 'code', name: 'Tariff', in: 'pricing', technology: 'Go interface', description: 'What every way of charging for a ride must answer.', at: at(1, 0), size: CLASS,
    uml: { metaclass: 'Interface', operations: [{ name: 'Price', parameters: [{ name: 'ride', type: 'Ride' }], returnType: 'Money' }] },
  },
  perMinuteTariff: {
    kind: 'code', name: 'PerMinuteTariff', in: 'pricing', technology: 'Go struct', description: 'Charges a start fee and then each minute.', at: at(0, 1), size: CLASS,
    uml: { metaclass: 'Class', attributes: [{ name: 'startFee', type: 'Money' }, { name: 'perMinute', type: 'Money' }], operations: [{ name: 'Price', parameters: [{ name: 'ride', type: 'Ride' }], returnType: 'Money' }] },
  },
  dayPassTariff: {
    kind: 'code', name: 'DayPassTariff', in: 'pricing', technology: 'Go struct', description: 'Rides are free all day after one payment.', at: at(2, 1), size: CLASS,
    uml: { metaclass: 'Class', attributes: [{ name: 'validUntil', type: 'Time' }], operations: [{ name: 'Price', parameters: [{ name: 'ride', type: 'Ride' }], returnType: 'Money' }] },
  },

  // Fleet Management's containers, after the split of module 6.
  fleetApi: { kind: 'container', name: 'Fleet API', in: 'fleetManagement', technology: 'Go', description: 'Plans repair jobs and the moves of bikes.', at: at(0, 0) },
  fleetStore: { kind: 'container', name: 'Fleet Store', in: 'fleetManagement', technology: 'PostgreSQL schema', shape: 'cylinder', description: 'Repair jobs, moves and parts in stock.', at: at(0, 1) },

  // Bike Telemetry's containers, which start inside Ride Platform (module 12's seed) and move out.
  telemetryApi: { kind: 'container', name: 'Telemetry API', in: 'bikeTelemetry', technology: 'Go', description: 'Keeps the latest readings of each bike and answers for them.', at: at(1, 0) },
  telemetryStore: { kind: 'container', name: 'Telemetry Store', in: 'bikeTelemetry', technology: 'PostgreSQL schema', shape: 'cylinder', description: 'Readings of battery and position, kept for 90 days.', at: at(1, 1) },
  bikeTelemetryTopic: { kind: 'container', name: 'bike-telemetry', in: 'bikeTelemetry', technology: 'MQTT topic', shape: 'queue', description: 'Carries the readings every bike sends each minute.', at: at(0, 0) },

  // Development: a workstation in the cloud for each developer, and real devices from the workshop.
  devWorkstation: { kind: 'deploymentNode', name: 'Dev Workstation', on: DEVELOPMENT, technology: 'Cloud virtual machine, one per developer', description: "A developer's own machine: all of the platform but the devices runs here.", at: at(0, 0) },
  testPhone: { kind: 'deploymentNode', name: 'Test Phone', on: DEVELOPMENT, technology: 'Android phone from the workshop', description: 'A real phone with the latest build of the Rider App.', at: at(2, 0) },
  workshopTablet: { kind: 'deploymentNode', name: 'Workshop Tablet', on: DEVELOPMENT, technology: 'Tablet with a current browser', description: "The fleet team's tablet, borrowed to try the Ops Console.", at: at(2, 1) },
  docker: { kind: 'deploymentNode', name: 'Docker', in: 'devWorkstation', technology: 'Docker Compose', description: 'Runs the services of the compose file.', at: at(0, 0) },
  devPostgres: { kind: 'deploymentNode', name: 'ride-db', in: 'docker', technology: 'postgres:16', description: 'The database server of the compose file.', at: at(0, 1) },
  devBroker: { kind: 'deploymentNode', name: 'broker', in: 'docker', technology: 'eclipse-mosquitto:2', description: 'The MQTT broker of the compose file.', at: at(2, 1) },
  lockSimulator: { kind: 'infrastructureNode', name: 'Lock Simulator', in: 'docker', technology: 'Go', description: 'Answers unlock requests as a hundred made-up locks would.', at: at(2, 2) },

  // Live: the bikes, the riders' phones, one region of a public cloud, the payment network.
  ridersPhone: { kind: 'deploymentNode', name: "Rider's Phone", on: LIVE, technology: 'iOS or Android', description: 'The phone of each rider, with the app from the store.', at: at(0, 0) },
  cloudRegion: { kind: 'deploymentNode', name: 'Cloud Region', on: LIVE, technology: 'Public cloud, one region', description: 'Where Bike Share runs its servers.', at: at(2, 0) },
  bike: { kind: 'deploymentNode', name: 'Bike', on: LIVE, technology: 'E-bike with a smart lock', instances: '1500', description: 'Each bike of the fleet, with its lock on a mobile network.', at: at(0, 1) },
  paymentNetwork: { kind: 'deploymentNode', name: 'Payment Network', on: LIVE, technology: 'Run by the Payment Provider', description: 'Where live card payments are taken; Bike Share sees only its API.', at: at(2, 1) },
  dns: { kind: 'infrastructureNode', name: 'DNS', in: 'cloudRegion', technology: 'Managed DNS', description: "Answers for the platform's domain names.", at: at(1, 0) },
  loadBalancer: { kind: 'infrastructureNode', name: 'Load Balancer', in: 'cloudRegion', technology: 'Managed load balancer', description: 'Spreads the requests of the apps over the pods.', at: at(1, 1) },
  cdn: { kind: 'deploymentNode', name: 'CDN', in: 'cloudRegion', technology: 'Content delivery network', description: 'Serves the files of the Ops Console from near its users.', at: at(0, 1) },
  kubernetes: { kind: 'deploymentNode', name: 'Kubernetes Cluster', in: 'cloudRegion', technology: 'Managed Kubernetes', description: 'Runs the services of the platform in pods.', at: at(1, 2) },
  livePostgres: { kind: 'deploymentNode', name: 'Managed PostgreSQL', in: 'cloudRegion', technology: 'PostgreSQL 16', description: 'The database server, with a standby in a second zone.', at: at(0, 2) },
  liveBroker: { kind: 'deploymentNode', name: 'Managed MQTT Broker', in: 'cloudRegion', technology: 'MQTT 5', description: 'The broker the locks and the gateway connect to.', at: at(2, 2) },
  objectStorage: { kind: 'deploymentNode', name: 'Object Storage', in: 'cloudRegion', technology: 'Object storage', description: 'Keeps files for years at a low price.', at: at(2, 1) },
  rideApiPod: { kind: 'deploymentNode', name: 'Ride API Pod', in: 'kubernetes', technology: 'Kubernetes pod', instances: '2..6', description: 'One copy of the Ride API; more at rush hour.', at: at(0, 0) },
  lockGatewayPod: { kind: 'deploymentNode', name: 'Lock Gateway Pod', in: 'kubernetes', technology: 'Kubernetes pod', instances: '2', description: 'One copy of the Lock Gateway.', at: at(2, 0) },
} as const satisfies Record<string, BoxSpec>

export type BoxKey = keyof typeof BOXES

const spec = (key: BoxKey): BoxSpec => BOXES[key]

/** A line of the example. */
export interface LineSpec {
  from: BoxKey
  to: BoxKey
  label: string
  technology?: string
  line?: LineStyle
  uml?: UmlConnection
  /** The box whose inside it is drawn on; none: the Overview. */
  on?: BoxKey
}

export const LINES = {
  // The System Context of Ride Platform (module 3).
  riderRents: { from: 'rider', to: 'ridePlatform', label: 'Finds, unlocks and pays for bikes with' },
  technicianChecks: { from: 'fleetTechnician', to: 'ridePlatform', label: 'Sees broken and stranded bikes in' },
  agentLooksUp: { from: 'supportAgent', to: 'ridePlatform', label: 'Looks up trips and gives refunds in' },
  platformCharges: { from: 'ridePlatform', to: 'paymentProvider', label: 'Charges riders through' },
  platformMaps: { from: 'ridePlatform', to: 'mapService', label: 'Gets street maps and routes from' },
  platformNotifies: { from: 'ridePlatform', to: 'pushSms', label: 'Sends receipts and alerts through' },
  plannerReads: { from: 'journeyPlanner', to: 'ridePlatform', label: 'Reads where bikes are free from' },

  // Ride Platform's containers (module 5).
  riderUsesApp: { from: 'rider', to: 'riderApp', label: 'Finds and unlocks bikes with', on: 'ridePlatform' },
  technicianUsesConsole: { from: 'fleetTechnician', to: 'opsConsole', label: 'Checks bikes and stations in', on: 'ridePlatform' },
  agentUsesConsole: { from: 'supportAgent', to: 'opsConsole', label: 'Looks up trips and refunds in', on: 'ridePlatform' },
  appCallsApi: { from: 'riderApp', to: 'rideApi', label: 'Asks for bikes and starts rides through', technology: 'HTTPS/JSON', on: 'ridePlatform' },
  appDrawsMap: { from: 'riderApp', to: 'mapService', label: 'Draws the map with', technology: 'HTTPS', on: 'ridePlatform' },
  consoleCallsApi: { from: 'opsConsole', to: 'rideApi', label: 'Reads and changes bikes and trips through', technology: 'HTTPS/JSON', on: 'ridePlatform' },
  apiStores: { from: 'rideApi', to: 'rideStore', label: 'Reads and writes riders, bikes and trips in', technology: 'SQL', on: 'ridePlatform' },
  apiPublishes: { from: 'rideApi', to: 'lockEvents', label: 'Publishes unlock requests to', technology: 'MQTT', on: 'ridePlatform' },
  apiArchives: { from: 'rideApi', to: 'tripArchive', label: 'Writes finished trips to', technology: 'HTTPS', on: 'ridePlatform' },
  apiCharges: { from: 'rideApi', to: 'paymentProvider', label: 'Charges riders through', technology: 'HTTPS/JSON', on: 'ridePlatform' },
  apiNotifies: { from: 'rideApi', to: 'pushSms', label: 'Sends receipts and alerts through', technology: 'HTTPS/JSON', on: 'ridePlatform' },
  plannerReadsApi: { from: 'journeyPlanner', to: 'rideApi', label: 'Reads where bikes are free from', technology: 'HTTPS/JSON', on: 'ridePlatform' },
  gatewaySubscribes: { from: 'lockGateway', to: 'lockEvents', label: 'Subscribes to unlock requests on', technology: 'MQTT', on: 'ridePlatform' },
  gatewayCommands: { from: 'lockGateway', to: 'smartLock', label: 'Sends open commands to', technology: 'MQTT over a mobile network', on: 'ridePlatform' },
  lockReports: { from: 'smartLock', to: 'lockGateway', label: 'Reports that it is shut to', technology: 'MQTT over a mobile network', on: 'ridePlatform' },
  gatewayRecords: { from: 'lockGateway', to: 'rideStore', label: 'Records the state of each lock in', technology: 'SQL', on: 'ridePlatform' },

  // Fleet Management's containers (module 6).
  technicianPlans: { from: 'fleetTechnician', to: 'fleetApi', label: 'Plans repairs and moves with', technology: 'HTTPS', on: 'fleetManagement' },
  fleetStores: { from: 'fleetApi', to: 'fleetStore', label: 'Keeps repair jobs and moves in', technology: 'SQL', on: 'fleetManagement' },

  // The Ride API's components (module 7): no technology between parts of one process.
  handlersUnlock: { from: 'rideHandlers', to: 'unlockService', label: 'Asks to unlock a bike with', on: 'rideApi' },
  handlersAccounts: { from: 'rideHandlers', to: 'accounts', label: 'Checks who the rider is with', on: 'rideApi' },
  handlersPrice: { from: 'rideHandlers', to: 'pricing', label: 'Gets the price of a ride from', on: 'rideApi' },
  handlersPay: { from: 'rideHandlers', to: 'paymentAdapter', label: 'Takes payment for a ride through', on: 'rideApi' },
  handlersNotify: { from: 'rideHandlers', to: 'notifier', label: 'Sends a receipt with', on: 'rideApi' },
  unlockAudits: { from: 'unlockService', to: 'auditLog', label: 'Records each unlock in', on: 'rideApi' },
  accountsAudit: { from: 'accounts', to: 'auditLog', label: 'Records changes of riders in', on: 'rideApi' },
  paymentsAudit: { from: 'paymentAdapter', to: 'auditLog', label: 'Records each charge in', on: 'rideApi' },
  appCallsHandlers: { from: 'riderApp', to: 'rideHandlers', label: 'Asks for bikes and starts rides through', technology: 'HTTPS/JSON', on: 'rideApi' },
  consoleCallsHandlers: { from: 'opsConsole', to: 'rideHandlers', label: 'Reads and changes bikes and trips through', technology: 'HTTPS/JSON', on: 'rideApi' },
  unlockPublishes: { from: 'unlockService', to: 'lockEvents', label: 'Publishes unlock requests to', technology: 'MQTT', on: 'rideApi' },
  unlockStores: { from: 'unlockService', to: 'rideStore', label: 'Records the start of a ride in', technology: 'SQL', on: 'rideApi' },
  accountsRead: { from: 'accounts', to: 'rideStore', label: 'Reads and writes riders in', technology: 'SQL', on: 'rideApi' },
  pricingReads: { from: 'pricing', to: 'rideStore', label: 'Reads the tariffs from', technology: 'SQL', on: 'rideApi' },
  adapterCharges: { from: 'paymentAdapter', to: 'paymentProvider', label: 'Charges riders through', technology: 'HTTPS/JSON', on: 'rideApi' },
  notifierSends: { from: 'notifier', to: 'pushSms', label: 'Sends receipts and alerts through', technology: 'HTTPS/JSON', on: 'rideApi' },
  plannerReadsHandlers: { from: 'journeyPlanner', to: 'rideHandlers', label: 'Reads where bikes are free from', technology: 'HTTPS/JSON', on: 'rideApi' },
  handlersArchive: { from: 'rideHandlers', to: 'tripArchive', label: 'Writes finished trips to', technology: 'HTTPS', on: 'rideApi' },

  // The code inside Pricing (module 8): each tariff is a Tariff.
  perMinuteIsTariff: { from: 'perMinuteTariff', to: 'tariff', label: 'Is a', uml: { metaclass: 'Realization' }, on: 'pricing' },
  dayPassIsTariff: { from: 'dayPassTariff', to: 'tariff', label: 'Is a', uml: { metaclass: 'Realization' }, on: 'pricing' },

  // The landscape (module 11): what the other systems of Bike Share do with each other.
  agentAnswers: { from: 'supportAgent', to: 'supportDesk', label: 'Answers riders in' },
  deskLooksUp: { from: 'supportDesk', to: 'ridePlatform', label: 'Looks up the trips of a rider in' },
  technicianFleet: { from: 'fleetTechnician', to: 'fleetManagement', label: 'Plans repairs and moves with' },
  fleetReadsTelemetry: { from: 'fleetManagement', to: 'bikeTelemetry', label: 'Reads battery and position of each bike from' },
  platformBooks: { from: 'ridePlatform', to: 'finance', label: 'Sends the takings of each day to' },
  adviserFiles: { from: 'taxAdviser', to: 'finance', label: 'Files the tax returns from the books in' },
  deskCallsApi: { from: 'supportDesk', to: 'rideApi', label: 'Looks up the trips of a rider in', technology: 'HTTPS/JSON', on: 'ridePlatform' },
  apiSendsTakings: { from: 'rideApi', to: 'finance', label: 'Sends the takings of each day to', technology: 'SFTP, CSV', on: 'ridePlatform' },

  // Telemetry, after module 12: a topic in place of the hub, each reader subscribed.
  lockSendsReadings: { from: 'smartLock', to: 'bikeTelemetryTopic', label: 'Publishes battery and position to', technology: 'MQTT', on: 'bikeTelemetry' },
  telemetrySubscribes: { from: 'telemetryApi', to: 'bikeTelemetryTopic', label: 'Subscribes to readings on', technology: 'MQTT', on: 'bikeTelemetry' },
  apiSubscribesLowBattery: { from: 'rideApi', to: 'bikeTelemetryTopic', label: 'Subscribes to low battery alerts on', technology: 'MQTT', on: 'bikeTelemetry' },
  telemetryStores: { from: 'telemetryApi', to: 'telemetryStore', label: 'Keeps readings in', technology: 'SQL', on: 'bikeTelemetry' },
  fleetAsksTelemetry: { from: 'fleetApi', to: 'telemetryApi', label: 'Reads battery and position of each bike from', technology: 'HTTPS/JSON', on: 'fleetManagement' },
  unlockSubscribesLowBattery: { from: 'unlockService', to: 'bikeTelemetryTopic', label: 'Subscribes to low battery alerts on', technology: 'MQTT', on: 'rideApi' },

  // Where it runs (module 10): lines between nodes, drawn inside the node around them.
  simulatorAnswers: { from: 'lockSimulator', to: 'devBroker', label: 'Answers unlock requests through', technology: 'MQTT', on: 'docker' },
  dnsPoints: { from: 'dns', to: 'loadBalancer', label: "Points the API's name at", on: 'cloudRegion' },
  balancerForwards: { from: 'loadBalancer', to: 'kubernetes', label: 'Forwards the requests of the apps to', technology: 'HTTPS', on: 'cloudRegion' },
} as const satisfies Record<string, LineSpec>

export type LineKey = keyof typeof LINES

// Finding the boxes and lines of the example in a workspace: by kind and loose name, in the box
// they belong in, so a box the learner named "ride platform" is still Ride Platform.

/** How a box of the example is known in a workspace: its kind, its name loosely, the box it stands in. */
export function matchOf(key: BoxKey): ObjectMatch {
  const box = spec(key)
  return { kind: box.kind, name: box.name, parent: box.in === undefined ? 'top' : matchOf(box.in as BoxKey) }
}

/** The id of a box of the example in a workspace; none when it is not there. */
export function boxId(ws: Workspace, key: BoxKey): string | undefined {
  return findObjects(ws, matchOf(key))[0]?.id
}

/** An added view of the Overview by its name: a deployment environment. */
export function namedView(ws: Workspace, name: string): View | undefined {
  return ws.views.find((v) => v.scope === undefined && v.name === name && !v.flow && v.context === undefined && v.interaction === undefined)
}

/** The view inside a box: its first one. */
export const inside = (id: string) => `inside-${id}`

/** The view a view is as it is opened, brought up to date. */
function opened(ws: Workspace, viewId: string): View | undefined {
  return openView(ws, viewId).views.find((v) => v.id === viewId)
}

/** Whether a box has a card on a view, as the view is when it is opened. */
export function shownOn(ws: Workspace, viewId: string, id: string): boolean {
  return Object.hasOwn(opened(ws, viewId)?.positions ?? {}, id)
}

/** An added view of the Overview, made when it is not there; its id. */
export function ensureNamedView(plan: Plan, name: string): string {
  const there = namedView(plan.state, name)
  if (there) return there.id
  plan.do({ type: 'viewAdded', view: ROOT_VIEW_ID, name, copy: false })
  return namedView(plan.state, name)!.id
}

/** The view a box of the example is made on; made when it is an environment that is not there. */
function homeView(plan: Plan, key: BoxKey): string | undefined {
  const box = spec(key)
  if (box.in !== undefined) {
    const parent = ensureBox(plan, box.in as BoxKey)
    return parent === undefined ? undefined : inside(parent)
  }
  return box.on === undefined ? ROOT_VIEW_ID : ensureNamedView(plan, box.on)
}

/**
 * A box of the example, made where it belongs with its words and at its place when it is not
 * there (and the boxes it stands in first); what it lacks of its words is given. Its id; none
 * when it cannot be made.
 */
export function ensureBox(plan: Plan, key: BoxKey): string | undefined {
  const box = spec(key)
  const view = homeView(plan, key)
  if (view === undefined) return undefined
  const found = boxId(plan.state, key)
  if (found === undefined) {
    const before = new Set(plan.state.model.objects.map((o) => o.id))
    const details = {
      description: box.description,
      ...(box.technology !== undefined && { technology: box.technology }),
      ...(box.external && { external: true }),
      ...(box.shape !== undefined && { shape: box.shape }),
      ...(box.instances !== undefined && { instances: box.instances }),
      ...(box.uml !== undefined && { uml: box.uml }),
    }
    const after = plan.do({ type: 'objectAdded', view, kind: box.kind, name: box.name, details, at: box.at, ...(box.size && { size: box.size }) })
    const made = after.model.objects.find((o) => !before.has(o.id))?.id
    // Where the model put it when the place was not free as it was added: moved there, when it is now.
    const put = made === undefined ? undefined : opened(plan.state, view)?.positions[made]
    if (made !== undefined && put && (put.x !== box.at.x || put.y !== box.at.y)) {
      // A card the view put around a smaller frame may stand there: out of the way first.
      const size = opened(plan.state, view)?.sizes?.[made] ?? CARD
      if (view !== ROOT_VIEW_ID) clearAround(plan, view, { ...box.at, ...size })
      plan.do({ type: 'objectsMoved', view, moves: [{ object: made, to: box.at }] })
    }
    return made
  }
  if (!shownOn(plan.state, view, found)) plan.do({ type: 'objectPlaced', view, object: found, at: box.at })
  const object = plan.state.model.objects.find((o) => o.id === found)!
  const lacking = {
    ...((object.description ?? '').trim() === '' && { description: box.description }),
    ...(box.technology !== undefined && (object.technology ?? '').trim() === '' && { technology: box.technology }),
    ...(box.external && object.external !== true && { external: true }),
    ...(box.instances !== undefined && object.instances === undefined && { instances: box.instances }),
  }
  if (Object.keys(lacking).length > 0) plan.do({ type: 'objectEdited', object: found, name: object.name, details: lacking })
  return found
}

/** Puts a box of the example on a view at a place, when it has no card there yet. */
export function show(plan: Plan, viewId: string, key: BoxKey, place?: Point): string | undefined {
  const id = ensureBox(plan, key)
  if (id !== undefined && !shownOn(plan.state, viewId, id)) plan.do({ type: 'objectPlaced', view: viewId, object: id, ...(place && { at: place }) })
  return id
}

/** The id of a line of the example in a workspace: the first from its one end to its other. */
export function lineId(ws: Workspace, key: LineKey): string | undefined {
  const line: LineSpec = LINES[key]
  const from = boxId(ws, line.from)
  const to = boxId(ws, line.to)
  return ws.model.connections.find((c) => c.from === from && c.to === to)?.id
}

/**
 * A line of the example: made on its view when it is not there (its ends first, and put on that
 * view), labelled when its label is missing or says nothing, given the technology and the line's
 * style it lacks. Its id.
 */
export function ensureLine(plan: Plan, key: LineKey): string | undefined {
  const line: LineSpec = LINES[key]
  const from = ensureBox(plan, line.from)
  const to = ensureBox(plan, line.to)
  if (from === undefined || to === undefined) return undefined
  let found = plan.state.model.connections.find((c) => c.from === from && c.to === to)
  if (!found) {
    const owner = line.on === undefined ? undefined : ensureBox(plan, line.on)
    const view = owner === undefined ? ROOT_VIEW_ID : inside(owner)
    for (const end of [from, to]) if (!shownOn(plan.state, view, end)) plan.do({ type: 'objectPlaced', view, object: end })
    plan.do({
      type: 'connected',
      view,
      from,
      to,
      label: line.label,
      ...(line.technology !== undefined && { technology: line.technology }),
      ...(line.uml !== undefined && { uml: line.uml }),
    })
    found = plan.state.model.connections.find((c) => c.from === from && c.to === to)
    if (!found) return undefined
  } else {
    const label = (found.label ?? '').trim()
    const labelOk = label !== '' && !isVagueLabel(label)
    const technologyOk = line.technology === undefined || (found.technology ?? '').trim() !== ''
    if (!labelOk || !technologyOk) {
      plan.do({ type: 'connectionLabelled', connection: found.id, label: labelOk ? label : line.label, ...(!technologyOk && { technology: line.technology }) })
    }
  }
  if (line.line !== undefined && found.line !== line.line) plan.do({ type: 'connectionLined', connection: found.id, line: line.line })
  return found.id
}

/** Deploys a container or software system of the example in a deployment node of it (J83), its card at `place` there. */
export function deploy(plan: Plan, node: BoxKey, key: BoxKey, place?: Point): void {
  const nodeId = ensureBox(plan, node)
  const id = ensureBox(plan, key)
  if (nodeId === undefined || id === undefined) return
  const view = opened(plan.state, inside(nodeId))
  if (!view?.deployed?.includes(id)) plan.do({ type: 'objectPlaced', view: inside(nodeId), object: id, ...(place && { at: place }) })
}

/** Puts boxes of the example in a frame on a view, unless a frame of that name holds them all. */
export function frame(plan: Plan, viewId: string, keys: readonly BoxKey[], name: string, what: string): void {
  const ids = keys.map((key) => ensureBox(plan, key)).filter((id): id is string => id !== undefined)
  const group = opened(plan.state, viewId)?.groups?.find((g) => g.name === name)
  if (group && ids.every((id) => group.members.includes(id))) return
  plan.do({ type: 'cardsGrouped', view: viewId, objects: ids, name, what })
}

/** The flow of a box by its name; none when it has none. */
export function flowOf(ws: Workspace, scope: string, name: string): View | undefined {
  return ws.views.find((v) => v.flow !== undefined && v.scope === scope && v.name === name)
}

/** The tag group that says which team owns a box (module 12): a perspective (module 14). */
export const OWNER = 'Owner'

/** The flow "Unlock a bike" (module 9): where its cards stand, and its steps. */
export const UNLOCK_FLOW = {
  name: 'Unlock a bike',
  places: [
    ['riderApp', at(0, 0)],
    ['rideApi', at(1, 0)],
    ['rideStore', at(1, 1)],
    ['lockEvents', at(2, 0)],
    ['lockGateway', at(3, 0)],
    ['smartLock', at(3, 1)],
  ],
  steps: [
    { line: 'appCallsApi', text: 'Asks to unlock the bike', technology: 'HTTPS/JSON' },
    { line: 'apiStores', text: 'Records the start of the ride', technology: 'SQL' },
    { line: 'apiPublishes', text: 'Publishes the unlock request', technology: 'MQTT' },
    { line: 'gatewaySubscribes', text: 'Takes the request', technology: 'MQTT' },
    { line: 'gatewayCommands', text: 'Tells the lock to open', technology: 'MQTT' },
    { line: 'gatewayCommands', text: 'Says that it is open', reverse: true },
    { line: 'appCallsApi', text: 'Shows that the ride has begun', reverse: true },
  ],
} as const satisfies { name: string; places: readonly (readonly [BoxKey, Point])[]; steps: readonly { line: LineKey; text: string; technology?: string; reverse?: boolean }[] }

/** The decisions the course records (modules 10 and 14), as `decisionAdded` takes them. */
export const DECISIONS = {
  lockSimulator: {
    title: 'Use a lock simulator in development',
    date: '2026-03-02',
    context: 'Tests must see locks fail: one that stays silent, one that answers twice, one with a flat battery. A real lock cannot be told to fail, and every test run should begin with all locks shut and charged.',
    decision: 'A small program in the compose file plays a hundred locks, and a test can tell any of them how to misbehave.',
    consequences: "Each developer's workstation has locks of its own. What only real hardware shows is caught on the workshop's test bikes before a release.",
    boxes: ['lockSimulator'],
  },
  lockPush: {
    title: 'Push open commands to the locks',
    date: '2026-04-14',
    context: 'Each lock asked the Ride API over HTTPS every two seconds whether to open: 750 requests a second from 1500 bikes, day and night, batteries flat within days, and riders still waiting up to two seconds.',
    decision: 'Each lock keeps one MQTT connection open to the Lock Gateway. The Ride API publishes unlock requests to lock-events, and the gateway sends them down that connection at once.',
    consequences: 'Unlocks arrive at once, and an idle lock costs a heartbeat every few minutes. The gateway holds 1500 open connections, so it runs and scales apart from the Ride API.',
    boxes: ['lockGateway', 'smartLock'],
  },
} as const satisfies Record<string, { title: string; date: string; context: string; decision: string; consequences: string; boxes: readonly BoxKey[] }>

/** Records a decision of the course, unless one of its title is there. */
export function ensureDecision(plan: Plan, key: keyof typeof DECISIONS): void {
  const said = DECISIONS[key]
  if (plan.state.decisions?.some((d) => d.title === said.title)) return
  const boxes = said.boxes.map((box) => ensureBox(plan, box)).filter((id): id is string => id !== undefined)
  plan.do({ type: 'decisionAdded', title: said.title, date: said.date, status: 'accepted', context: said.context, decision: said.decision, consequences: said.consequences, boxes })
}

/** The key's entry for a deployment node drawn as a device, and what the course says it means (module 10). */
export const DEVICE_NODE = { entry: 'shape:deploymentNode:device', label: 'Device', meaning: 'Hardware out in the street: reached only over the mobile network' } as const

/** A box of the example drawn in the Device shape, when it is not yet. */
export function asDevice(plan: Plan, key: BoxKey): void {
  const id = ensureBox(plan, key)
  const object = plan.state.model.objects.find((o) => o.id === id)
  if (object && object.shape !== 'device') plan.do({ type: 'objectEdited', object: object.id, name: object.name, details: { shape: 'device' } })
}

type Box = Point & { width: number; height: number }
const overlaps = (a: Box, b: Box, gap: number) => a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height + gap && b.y < a.y + a.height + gap

/**
 * The frame of the box a view is inside as the editor draws it: around its cards, as the model
 * has it (`frameOfView`), and around the label of each line between two of them. The editor's
 * layout engine puts a label beside its line, on a side it picks, so the label is taken as lying
 * on either side of the line's middle. Its width is the one the editor reckons without a canvas:
 * 7 pixels a letter, with the label's padding.
 */
export function labelledFrame(ws: Workspace, viewId: string): Box | undefined {
  const frame = frameOfView(ws, viewId)
  const view = ws.views.find((v) => v.id === viewId)
  if (!frame || !view) return frame
  const card = (id: string): Box => ({ ...view.positions[id]!, width: view.sizes?.[id]?.width ?? CARD.width, height: view.sizes?.[id]?.height ?? CARD.height })
  const held = (id: string) => Object.hasOwn(view.positions, id) && holdsCard(ws, viewId, id)
  const boxes = [frame]
  for (const line of ws.model.connections) {
    if (!held(line.from) || !held(line.to) || line.from === line.to) continue
    const words = [line.label, line.technology && `[${line.technology}]`].filter(Boolean).join(' ')
    if (words === '') continue
    const [a, b] = [card(line.from), card(line.to)]
    const middle = { x: (a.x + a.width / 2 + b.x + b.width / 2) / 2, y: (a.y + a.height / 2 + b.y + b.height / 2) / 2 }
    const size = { width: words.length * 7 + 12, height: 22 }
    boxes.push({ x: middle.x - size.width - 4 - FRAME.side, y: middle.y - size.height - 4 - FRAME.top, width: 2 * (size.width + 4 + FRAME.side), height: 2 * (size.height + 4) + FRAME.top + FRAME.bottom })
  }
  const x = Math.min(...boxes.map((box) => box.x))
  const y = Math.min(...boxes.map((box) => box.y))
  return { x, y, width: Math.max(...boxes.map((box) => box.x + box.width)) - x, height: Math.max(...boxes.map((box) => box.y + box.height)) - y }
}

/**
 * Cards around the frame of an opened box that its parts grew over, moved clear of it: a view
 * puts what a box's parts are connected to around the frame as it is then, and parts added later
 * make the frame larger, the labels of the lines between them too (`labelledFrame`). Each card
 * closer to the frame than the view puts its neighbours (`FRAME.gap`) goes to the row above the frame or under it, whichever side it stood on, at the
 * first free place from where it was. Nothing changes where all is clear.
 */
export function clearOfFrames(plan: Plan): void {
  for (const id of plan.state.views.map((v) => v.id)) {
    const before = plan.state.views.find((v) => v.id === id)
    if (before?.scope === undefined || before.flow || before.interaction) continue
    clearAround(plan, id)
  }
}

/**
 * Moves the cards of a view that its box does not hold out of the way of its frame, and of a
 * place a part is wanted at (`also`), when they stand closer to them than `FRAME.gap`; then
 * those that are no other part of the box around either out of the way of its boundary (J96),
 * which goes around the frame and those parts.
 */
function clearAround(plan: Plan, id: string, also?: Box): void {
  clearOf(plan, id, false, also)
  clearOf(plan, id, true)
}

/** Moves cards out of the way of the frame of a view's box (`clearAround`), or of the boundary around it. */
function clearOf(plan: Plan, id: string, boundary: boolean, also?: Box): void {
  const ws = openView(plan.state, id)
  const view = ws.views.find((v) => v.id === id)
  const own = labelledFrame(ws, id)
  if (!view || !own) return
  const enclosing = boundary ? enclosingOf(ws, id) : undefined
  if (boundary && !enclosing) return
  const members = new Set(enclosing?.members ?? [])
  const zone = enclosing ? boundaryAround(own, enclosing.members.map((card) => ({ ...view.positions[card]!, width: view.sizes?.[card]?.width ?? CARD.width, height: view.sizes?.[card]?.height ?? CARD.height }))) : own
  const frame = also === undefined ? zone : around(zone, also)
  const box = (card: string): Box => ({ ...view.positions[card]!, width: view.sizes?.[card]?.width ?? CARD.width, height: view.sizes?.[card]?.height ?? CARD.height })
  const middle = frame.y + frame.height / 2
  const side = (card: string) => box(card).y + box(card).height / 2 - middle
  // The outermost first, so that each goes to a place the others have left.
  const inTheWay = Object.keys(view.positions)
    .filter((card) => !holdsCard(ws, id, card) && !members.has(card) && ownOf(view.attached, card) === undefined && overlaps(box(card), frame, FRAME.gap))
    .sort((a, b) => Math.abs(side(b)) - Math.abs(side(a)))
  if (inTheWay.length === 0) return
  const taken = Object.keys(view.positions).filter((card) => !inTheWay.includes(card)).map(box)
  const moves = inTheWay.map((card) => {
    const was = box(card)
    const above = side(card) < 0
    const spot = { ...was, y: above ? frame.y - FRAME.gap - was.height : frame.y + frame.height + FRAME.gap }
    while (taken.some((other) => overlaps(other, spot, CARD_GAP)) || overlaps(spot, frame, FRAME.gap)) spot.x += 340
    taken.push(spot)
    return { object: card, to: { x: spot.x, y: spot.y } }
  })
  plan.do({ type: 'objectsMoved', view: id, moves })
}

/** The boundary of the box around an opened one (J96): around its frame and the cards of its other parts, with `ENCLOSING_FRAME`. */
function boundaryAround(frame: Box, members: readonly Box[]): Box {
  const all = [frame, ...members]
  const x = Math.min(...all.map((box) => box.x)) - ENCLOSING_FRAME.side
  const y = Math.min(...all.map((box) => box.y)) - ENCLOSING_FRAME.top
  return { x, y, width: Math.max(...all.map((box) => box.x + box.width)) + ENCLOSING_FRAME.side - x, height: Math.max(...all.map((box) => box.y + box.height)) + ENCLOSING_FRAME.bottom - y }
}

/** The smallest box around two. */
function around(a: Box, b: Box): Box {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y }
}

/** Where riders' personal data is kept (module 14): a tag group of its own, looked through as a perspective. */
export const PERSONAL_DATA = { group: 'Personal data', tag: 'Kept here', boxes: ['rideStore', 'tripArchive'] } as const satisfies { group: string; tag: string; boxes: readonly BoxKey[] }

