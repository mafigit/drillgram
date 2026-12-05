import type { BoxKey } from './bikeShare'
import compose from './compose.yaml?raw'

/**
 * The compose file of Ride Platform's development setup (Tutorial 6/11), as course data: what
 * module 14's "Compare with Docker Compose" reads beside the model (`composeDrift`). It is the
 * Docker node of the Development environment (`parts.ts`): the Ride API and the Lock Gateway
 * built from their folders, a database server, an MQTT broker and the lock simulator.
 */
export const DEVELOPMENT_COMPOSE: string = compose

/** Each service of the compose file, and the box of Bike Share's model it is in development. */
export const COMPOSE_SERVICES: Readonly<Record<string, BoxKey>> = {
  'ride-api': 'rideApi',
  'lock-gateway': 'lockGateway',
  'ride-db': 'devPostgres',
  broker: 'devBroker',
  'lock-simulator': 'lockSimulator',
}
