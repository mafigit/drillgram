import Foundation

/// How a frame around cards is drawn in a cloud's style (J77): the colour, the line and the icon each
/// cloud's own diagrams give such a frame. A copy of apps/web/src/components/canvas/groupStyles.ts,
/// which the form lists; `GroupStyleTests` keep the two equal.
public enum GroupStyles {
  public struct Look: Equatable, Sendable {
    /// The style's name in the workspace (`GroupStyle`).
    public let id: String
    public let label: String
    public let cloud: String
    /// The colour of the line and the name, `#rrggbb`.
    public let colour: String
    public let dashed: Bool
    /// A light tint of the colour inside.
    public let tinted: Bool
    /// The icon at the frame's top left, from the icon library.
    public let icon: String?
  }

  /// The clouds, in the order the form lists them.
  public static let clouds = ["AWS", "Google Cloud", "Azure", "Kubernetes", "UML"]

  /// Every style, in the web's order.
  public static let all: [Look] = [
    Look(id: "awsCloud", label: "AWS Cloud", cloud: "AWS", colour: "#232f3e", dashed: false, tinted: false, icon: "aws-group-aws-cloud"),
    Look(id: "awsAccount", label: "AWS account", cloud: "AWS", colour: "#e7157b", dashed: false, tinted: false, icon: "aws-group-aws-account"),
    Look(id: "awsRegion", label: "Region", cloud: "AWS", colour: "#00a4a6", dashed: true, tinted: false, icon: "aws-group-region"),
    Look(id: "awsAvailabilityZone", label: "Availability Zone", cloud: "AWS", colour: "#00a4a6", dashed: true, tinted: false, icon: nil),
    Look(id: "awsVpc", label: "VPC", cloud: "AWS", colour: "#8c4fff", dashed: false, tinted: false, icon: "aws-group-virtual-private-cloud-vpc"),
    Look(id: "awsPublicSubnet", label: "Public subnet", cloud: "AWS", colour: "#7aa116", dashed: false, tinted: true, icon: "aws-group-public-subnet"),
    Look(id: "awsPrivateSubnet", label: "Private subnet", cloud: "AWS", colour: "#00a4a6", dashed: false, tinted: true, icon: "aws-group-private-subnet"),
    Look(id: "awsSecurityGroup", label: "Security group", cloud: "AWS", colour: "#dd344c", dashed: false, tinted: false, icon: nil),
    Look(id: "awsAutoScalingGroup", label: "Auto Scaling group", cloud: "AWS", colour: "#ed7100", dashed: true, tinted: false, icon: "aws-group-auto-scaling-group"),
    Look(id: "awsCorporateDataCenter", label: "Corporate data center", cloud: "AWS", colour: "#7d8998", dashed: false, tinted: false, icon: "aws-group-corporate-data-center"),
    Look(id: "gcpProject", label: "Project", cloud: "Google Cloud", colour: "#5f6368", dashed: false, tinted: true, icon: "gcp-project"),
    Look(id: "gcpRegion", label: "Region", cloud: "Google Cloud", colour: "#4285f4", dashed: true, tinted: false, icon: nil),
    Look(id: "gcpZone", label: "Zone", cloud: "Google Cloud", colour: "#5f6368", dashed: true, tinted: false, icon: nil),
    Look(id: "gcpVpc", label: "VPC network", cloud: "Google Cloud", colour: "#4285f4", dashed: false, tinted: false, icon: "gcp-virtual-private-cloud"),
    Look(id: "gcpSubnet", label: "Subnet", cloud: "Google Cloud", colour: "#34a853", dashed: true, tinted: true, icon: nil),
    Look(id: "azureSubscription", label: "Subscription", cloud: "Azure", colour: "#c69c00", dashed: false, tinted: false, icon: "azure-subscriptions"),
    Look(id: "azureResourceGroup", label: "Resource group", cloud: "Azure", colour: "#767676", dashed: true, tinted: false, icon: "azure-resource-groups"),
    Look(id: "azureRegion", label: "Region", cloud: "Azure", colour: "#0078d4", dashed: true, tinted: false, icon: nil),
    Look(id: "azureVnet", label: "Virtual network", cloud: "Azure", colour: "#0078d4", dashed: false, tinted: true, icon: "azure-virtual-networks"),
    Look(id: "azureSubnet", label: "Subnet", cloud: "Azure", colour: "#50a0d4", dashed: true, tinted: false, icon: "azure-subnet"),
    Look(id: "k8sCluster", label: "Cluster", cloud: "Kubernetes", colour: "#326ce5", dashed: false, tinted: false, icon: "kubernetes"),
    Look(id: "k8sNamespace", label: "Namespace", cloud: "Kubernetes", colour: "#326ce5", dashed: true, tinted: false, icon: "k8s-namespace"),
    Look(id: "k8sNode", label: "Node", cloud: "Kubernetes", colour: "#326ce5", dashed: false, tinted: true, icon: "k8s-worker-node"),
    Look(id: "umlPartition", label: "Partition", cloud: "UML", colour: "#52525b", dashed: false, tinted: false, icon: nil),
    Look(id: "umlInterruptibleRegion", label: "Interruptible region", cloud: "UML", colour: "#52525b", dashed: true, tinted: false, icon: nil),
  ]

  public static func look(_ id: String) -> Look? { all.first { $0.id == id } }
}
