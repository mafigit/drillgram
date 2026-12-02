import type { GroupStyle } from '@drillgram/model'

// How a frame around cards (a group, J52) is drawn when it has a cloud's style (J77): the
// colour, the line and the icon each cloud's own diagrams give such a frame. The colours follow
// the clouds' guides for their architecture diagrams (AWS's group styles; Google Cloud's,
// Azure's and Kubernetes' colours of their icon sets); a colour is no work of authorship, and
// nothing of theirs is copied but the icons, which are shown as they are (docs/icon-licences.md).

/** The clouds, in the order the form lists them. */
export const GROUP_STYLE_CLOUDS = ['AWS', 'Google Cloud', 'Azure', 'Kubernetes', 'UML'] as const
export type GroupStyleCloud = (typeof GROUP_STYLE_CLOUDS)[number]

export interface GroupStyleLook {
  label: string
  cloud: GroupStyleCloud
  /** The colour of the line and the name, as `#rrggbb`. */
  colour: string
  /** A dashed line; a solid one without. */
  dashed: boolean
  /** A light tint of the colour inside. */
  tinted?: true
  /** The icon at the frame's top left, from the icon library; none where the cloud draws none. */
  icon?: string
}

export const GROUP_STYLE: Record<GroupStyle, GroupStyleLook> = {
  awsCloud: { label: 'AWS Cloud', cloud: 'AWS', colour: '#232f3e', dashed: false, icon: 'aws-group-aws-cloud' },
  awsAccount: { label: 'AWS account', cloud: 'AWS', colour: '#e7157b', dashed: false, icon: 'aws-group-aws-account' },
  awsRegion: { label: 'Region', cloud: 'AWS', colour: '#00a4a6', dashed: true, icon: 'aws-group-region' },
  awsAvailabilityZone: { label: 'Availability Zone', cloud: 'AWS', colour: '#00a4a6', dashed: true },
  awsVpc: { label: 'VPC', cloud: 'AWS', colour: '#8c4fff', dashed: false, icon: 'aws-group-virtual-private-cloud-vpc' },
  awsPublicSubnet: { label: 'Public subnet', cloud: 'AWS', colour: '#7aa116', dashed: false, tinted: true, icon: 'aws-group-public-subnet' },
  awsPrivateSubnet: { label: 'Private subnet', cloud: 'AWS', colour: '#00a4a6', dashed: false, tinted: true, icon: 'aws-group-private-subnet' },
  awsSecurityGroup: { label: 'Security group', cloud: 'AWS', colour: '#dd344c', dashed: false },
  awsAutoScalingGroup: { label: 'Auto Scaling group', cloud: 'AWS', colour: '#ed7100', dashed: true, icon: 'aws-group-auto-scaling-group' },
  awsCorporateDataCenter: { label: 'Corporate data center', cloud: 'AWS', colour: '#7d8998', dashed: false, icon: 'aws-group-corporate-data-center' },
  gcpProject: { label: 'Project', cloud: 'Google Cloud', colour: '#5f6368', dashed: false, tinted: true, icon: 'gcp-project' },
  gcpRegion: { label: 'Region', cloud: 'Google Cloud', colour: '#4285f4', dashed: true },
  gcpZone: { label: 'Zone', cloud: 'Google Cloud', colour: '#5f6368', dashed: true },
  gcpVpc: { label: 'VPC network', cloud: 'Google Cloud', colour: '#4285f4', dashed: false, icon: 'gcp-virtual-private-cloud' },
  gcpSubnet: { label: 'Subnet', cloud: 'Google Cloud', colour: '#34a853', dashed: true, tinted: true },
  azureSubscription: { label: 'Subscription', cloud: 'Azure', colour: '#c69c00', dashed: false, icon: 'azure-subscriptions' },
  azureResourceGroup: { label: 'Resource group', cloud: 'Azure', colour: '#767676', dashed: true, icon: 'azure-resource-groups' },
  azureRegion: { label: 'Region', cloud: 'Azure', colour: '#0078d4', dashed: true },
  azureVnet: { label: 'Virtual network', cloud: 'Azure', colour: '#0078d4', dashed: false, tinted: true, icon: 'azure-virtual-networks' },
  azureSubnet: { label: 'Subnet', cloud: 'Azure', colour: '#50a0d4', dashed: true, icon: 'azure-subnet' },
  k8sCluster: { label: 'Cluster', cloud: 'Kubernetes', colour: '#326ce5', dashed: false, icon: 'kubernetes' },
  k8sNamespace: { label: 'Namespace', cloud: 'Kubernetes', colour: '#326ce5', dashed: true, icon: 'k8s-namespace' },
  k8sNode: { label: 'Node', cloud: 'Kubernetes', colour: '#326ce5', dashed: false, tinted: true, icon: 'k8s-worker-node' },
  // UML's frames of an activity (J106), in the grey of the text: a partition (swimlane), an
  // interruptible region (dashed, round corners).
  umlPartition: { label: 'Partition', cloud: 'UML', colour: '#52525b', dashed: false },
  umlInterruptibleRegion: { label: 'Interruptible region', cloud: 'UML', colour: '#52525b', dashed: true },
}
