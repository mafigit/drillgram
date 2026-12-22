//! The example of the C4 course (apps/web `tutorials/c4/bikeShare.ts`, `parts.ts`, `seeds.ts`): Bike
//! Share, every box, line and table of it as data. The words are written once, in the TypeScript:
//! the course file brings them (`course::keep`), and the code here names what it needs of them by
//! key, so a key that is misspelt does not compile and one the file lacks refuses the file.

use std::collections::HashMap;
use std::hash::Hash;
use std::rc::Rc;

use indexmap::IndexMap;
use serde::{Deserialize, Deserializer};
use serde_json::Value;

use crate::model::{Point, Size};

/// Keys of a table of the example, by the names they have in the TypeScript.
macro_rules! keys {
    ($(#[$about:meta])* $name:ident { $($key:ident,)* }) => {
        $(#[$about])*
        #[derive(Clone, Copy, Debug, Deserialize, Eq, Hash, PartialEq)]
        #[serde(rename_all = "camelCase")]
        pub(crate) enum $name { $($key,)* }

        impl $name {
            const ALL: &[$name] = &[$($name::$key,)*];
        }
    };
}

keys! {
    /// The boxes of the example (`BOXES`).
    BoxKey {
        Rider, FleetTechnician, SupportAgent, TaxAdviser, RidePlatform, FleetManagement,
        BikeTelemetry, Finance, SupportDesk, JourneyPlanner, PaymentProvider, MapService, PushSms,
        RiderApp, OpsConsole, RideApi, LockGateway, TripArchive, RideStore, LockEvents, SmartLock,
        RideHandlers, Accounts, UnlockService, Pricing, PaymentAdapter, AuditLog, Notifier, Tariff,
        PerMinuteTariff, DayPassTariff, FleetApi, FleetStore, TelemetryApi, TelemetryStore,
        BikeTelemetryTopic, DevWorkstation, TestPhone, WorkshopTablet, Docker, DevPostgres, DevBroker,
        LockSimulator, RidersPhone, CloudRegion, Bike, PaymentNetwork, Dns, LoadBalancer, Cdn,
        Kubernetes, LivePostgres, LiveBroker, ObjectStorage, RideApiPod, LockGatewayPod,
    }
}

keys! {
    /// The lines of the example (`LINES`).
    LineKey {
        RiderRents, TechnicianChecks, AgentLooksUp, PlatformCharges, PlatformMaps, PlatformNotifies,
        PlannerReads, RiderUsesApp, TechnicianUsesConsole, AgentUsesConsole, AppCallsApi, AppDrawsMap,
        ConsoleCallsApi, ApiStores, ApiPublishes, ApiArchives, ApiCharges, ApiNotifies,
        PlannerReadsApi, GatewaySubscribes, GatewayCommands, LockReports, GatewayRecords,
        TechnicianPlans, FleetStores, HandlersUnlock, HandlersAccounts, HandlersPrice, HandlersPay,
        HandlersNotify, UnlockAudits, AccountsAudit, PaymentsAudit, AppCallsHandlers,
        ConsoleCallsHandlers, UnlockPublishes, UnlockStores, AccountsRead, PricingReads,
        AdapterCharges, NotifierSends, PlannerReadsHandlers, HandlersArchive, PerMinuteIsTariff,
        DayPassIsTariff, AgentAnswers, DeskLooksUp, TechnicianFleet, FleetReadsTelemetry,
        PlatformBooks, AdviserFiles, DeskCallsApi, ApiSendsTakings, LockSendsReadings,
        TelemetrySubscribes, ApiSubscribesLowBattery, TelemetryStores, FleetAsksTelemetry,
        UnlockSubscribesLowBattery, SimulatorAnswers, DnsPoints, BalancerForwards,
    }
}

keys! {
    /// The decisions the course records (`DECISIONS`).
    DecisionKey {
        LockSimulator, LockPush,
    }
}

/// `BoxSpec`: a box of the example.
#[derive(Debug, Default, Deserialize)]
pub(crate) struct BoxSpec {
    pub kind: String,
    pub name: String,
    pub description: String,
    pub technology: Option<String>,
    #[serde(default)]
    pub external: bool,
    pub shape: Option<String>,
    pub instances: Option<String>,
    pub uml: Option<Value>,
    pub size: Option<Size>,
    /// The box it stands in; none: it stands inside no box.
    #[serde(rename = "in")]
    pub within: Option<BoxKey>,
    /// The added view of the Overview it is made on, by its name; none: the Overview.
    pub on: Option<String>,
    #[serde(default = "origin")]
    pub at: Point,
}

/// `LineSpec`: a line of the example.
#[derive(Debug, Deserialize)]
pub(crate) struct LineSpec {
    pub from: BoxKey,
    pub to: BoxKey,
    pub label: String,
    pub technology: Option<String>,
    /// The line's style.
    pub line: Option<String>,
    pub uml: Option<Value>,
    /// The box whose inside it is drawn on; none: the Overview.
    pub on: Option<BoxKey>,
}

/// A box of the first sketch, and what it really is (`SKETCH`).
#[derive(Debug, Deserialize)]
pub(crate) struct Sketched {
    pub name: String,
    pub at: Point,
    pub becomes: Vec<BoxKey>,
}

/// A line of the first sketch, by the names of its ends (`SKETCH_LINES`).
#[derive(Debug, Deserialize)]
pub(crate) struct SketchedLine {
    pub from: String,
    pub to: String,
    pub label: String,
}

/// What a line of a fault says.
#[derive(Debug, Default, Deserialize)]
pub(crate) struct Said {
    pub label: String,
    pub technology: String,
}

/// A box of a fault, with its words and the place of its card.
#[derive(Debug, Default, Deserialize)]
pub(crate) struct Faulty {
    pub name: String,
    #[serde(default)]
    pub technology: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub shape: Option<String>,
    #[serde(default = "origin")]
    pub at: Point,
}

/// `TELEMETRY_SEED`.
#[derive(Debug, Default, Deserialize)]
pub(crate) struct Telemetry {
    pub bus: Faulty,
    pub api: Faulty,
    pub store: Faulty,
}

/// A colour of lines, and what the key says of it.
#[derive(Debug, Default, Deserialize)]
pub(crate) struct Coloured {
    pub colour: String,
    pub meaning: String,
}

/// A box of the example with a technology of a fault's.
#[derive(Debug, Deserialize)]
pub(crate) struct Versioned {
    pub key: BoxKey,
    pub technology: String,
}

/// A box of the made-up system, and what the line to or from it says, where it has one.
#[derive(Debug, Default, Deserialize)]
pub(crate) struct Shelved {
    pub name: String,
    pub description: String,
    pub technology: Option<String>,
    pub at: Point,
    pub label: Option<String>,
}

/// Where a line of its context goes on inside, by the names of its ends.
#[derive(Debug, Deserialize)]
pub(crate) struct Reach {
    pub from: String,
    pub to: String,
    pub label: String,
    pub technology: String,
}

/// The made-up system of module 16: a city library's loans.
#[derive(Debug, Default, Deserialize)]
pub(crate) struct Library {
    pub focus: Shelved,
    pub people: Vec<Shelved>,
    pub outside: Shelved,
    pub containers: Vec<Shelved>,
    pub reaches: Vec<Reach>,
}

/// `UNLOCK_FLOW`: the flow "Unlock a bike", where its cards stand, and its steps.
#[derive(Debug, Default, Deserialize)]
pub(crate) struct UnlockFlow {
    pub name: String,
    pub places: Vec<(BoxKey, Point)>,
    pub steps: Vec<UnlockStep>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct UnlockStep {
    pub line: LineKey,
    pub text: String,
    pub technology: Option<String>,
    pub reverse: Option<bool>,
}

/// A decision of the course, as `decisionAdded` takes it.
#[derive(Debug, Default, Deserialize)]
pub(crate) struct Decided {
    pub title: String,
    pub date: String,
    pub context: String,
    pub decision: String,
    pub consequences: String,
    pub boxes: Vec<BoxKey>,
}

/// `DEVICE_NODE`: the key's entry for a node drawn as a device, and what it means.
#[derive(Debug, Default, Deserialize)]
pub(crate) struct DeviceNode {
    pub entry: String,
    pub label: String,
    pub meaning: String,
}

/// `PERSONAL_DATA`: where riders' personal data is kept.
#[derive(Debug, Default, Deserialize)]
pub(crate) struct PersonalData {
    pub group: String,
    pub tag: String,
    pub boxes: Vec<BoxKey>,
}

/// Everything the C4 course's code takes from its TypeScript.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Example {
    #[serde(deserialize_with = "shared")]
    pub boxes: HashMap<BoxKey, Rc<BoxSpec>>,
    #[serde(deserialize_with = "shared")]
    pub lines: HashMap<LineKey, Rc<LineSpec>>,
    pub development: String,
    pub live: String,
    /// `OWNER`: the tag group that says which team owns a box.
    pub owner: String,
    pub unlock_flow: UnlockFlow,
    #[serde(deserialize_with = "shared")]
    pub decisions: HashMap<DecisionKey, Rc<Decided>>,
    pub device_node: DeviceNode,
    pub personal_data: PersonalData,
    pub personal_data_names: Vec<String>,
    pub paying_names: Vec<String>,
    pub paying_parts: Vec<BoxKey>,
    pub sketch: Vec<Sketched>,
    pub sketch_lines: Vec<SketchedLine>,
    pub polling_line: Said,
    pub fleet_features: Vec<Faulty>,
    pub repairs_line: String,
    pub telemetry_seed: Telemetry,
    /// `NAMES` of module 1: the names that are right for each box the sketch becomes.
    pub names: IndexMap<BoxKey, Vec<String>>,
    /// `TABLES` of module 2: the tables somebody drew inside the Ride Store.
    pub tables: Vec<Faulty>,
    /// `MACHINES` of module 5: what somebody added to the container view.
    pub machines: Vec<Faulty>,
    /// `PROTOCOLS_INSIDE` of module 7: the calls inside one program a colleague gave a protocol.
    pub protocols_inside: Vec<(LineKey, String)>,
    /// `DUMP` of module 8: the other types a tool found in Pricing, and where each card stands.
    pub dump: Vec<(String, Point)>,
    /// `MOBILE` of module 13: the colour of the lines over the mobile network, and its meaning.
    pub mobile: Coloured,
    /// `SPOKE` of module 13: the box with a code name.
    pub spoke: Faulty,
    /// `EXACT_VERSIONS` of module 13: two containers with more than their major versions.
    pub exact_versions: Vec<Versioned>,
    /// `REPLY_LINE` of module 13: the arrow that only says that an answer comes back.
    pub reply_line: Said,
    /// `EXAMPLE` of module 16: the made-up system "Do it for me" draws.
    pub library: Library,
}

fn origin() -> Point {
    Point { x: 0.0, y: 0.0 }
}

/// A table whose entries are handed out without copying them.
fn shared<'de, D, K, T>(from: D) -> Result<HashMap<K, Rc<T>>, D::Error>
where
    D: Deserializer<'de>,
    K: Deserialize<'de> + Eq + Hash,
    T: Deserialize<'de>,
{
    let plain = HashMap::<K, T>::deserialize(from)?;
    Ok(plain.into_iter().map(|(k, v)| (k, Rc::new(v))).collect())
}

impl Example {
    /// Whether every key the code may name is there: the code takes no other care of it.
    pub(crate) fn whole(&self) -> Result<(), String> {
        let lacking = |what: &str, key: &dyn std::fmt::Debug| {
            Err(format!("no course file: the example has no {what} {key:?}"))
        };
        for key in BoxKey::ALL {
            if !self.boxes.contains_key(key) {
                return lacking("box", key);
            }
        }
        for key in LineKey::ALL {
            if !self.lines.contains_key(key) {
                return lacking("line", key);
            }
        }
        for key in DecisionKey::ALL {
            if !self.decisions.contains_key(key) {
                return lacking("decision", key);
            }
        }
        // A box in itself would never be found.
        for key in BoxKey::ALL {
            let mut at = Some(*key);
            for _ in 0..=BoxKey::ALL.len() {
                at = at.and_then(|key| self.boxes[&key].within);
            }
            if at.is_some() {
                return Err(format!("no course file: the box {key:?} stands in itself"));
            }
        }
        Ok(())
    }
}
