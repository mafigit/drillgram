//! The examples of the catalogue (J90), as `catalogue.ts`, `examples.ts` and `cloudExamples.ts`
//! build them: through the model's own editing functions, step by step, so an example never holds
//! what the editor could not have made. A step the model refuses is a fault of the port, said as
//! an odd answer, where the reference throws.

use std::borrow::Cow;

use serde_json::{Value, json};

use crate::boxes::{self, PointArg};
use crate::event::{Applied, NotApplied};
use crate::frames;
use crate::from_text::from_text;
use crate::loaded;
use crate::model::{
    Connection, ModelObject, Point, ROOT_VIEW_ID, Record, View, ViewGroup, Workspace,
};
use crate::opened;
use crate::quick::{HashMap, HashSet};
use crate::shared::Shared;

/// `EXAMPLE_EDITION`: the bookshop's edition the editor loads. 1: the landscape and the diagrams
/// inside three boxes; 2: also the flow "Checkout" and the view "Deployment".
pub const EXAMPLE_EDITION: f64 = 2.0;

/// An example of the catalogue: its id and the edition a log keeps when it loads it.
struct Example {
    id: &'static str,
    edition: f64,
    build: fn(f64) -> Applied<Workspace>,
}

const EXAMPLES: &[Example] = &[
    Example {
        id: "bookshop",
        edition: EXAMPLE_EDITION,
        build: bookshop,
    },
    Example {
        id: "aws-three-tier",
        edition: 1.0,
        build: |_| aws_three_tier(),
    },
    Example {
        id: "aws-serverless",
        edition: 1.0,
        build: |_| aws_serverless(),
    },
    Example {
        id: "aws-data-lake",
        edition: 1.0,
        build: |_| aws_data_lake(),
    },
    Example {
        id: "gcp-cloud-run",
        edition: 1.0,
        build: |_| gcp_cloud_run(),
    },
    Example {
        id: "gcp-gke",
        edition: 1.0,
        build: |_| gcp_gke(),
    },
    Example {
        id: "gcp-analytics",
        edition: 1.0,
        build: |_| gcp_analytics(),
    },
];

/// The ids of the catalogue's examples, in its order.
pub(crate) const EXAMPLE_IDS: &[&str] = &[
    "bookshop",
    "aws-three-tier",
    "aws-serverless",
    "aws-data-lake",
    "gcp-cloud-run",
    "gcp-gke",
    "gcp-analytics",
];

/// The edition of an example the editor loads (`exampleNamed(id).edition`).
pub(crate) fn edition_of(id: &str) -> Option<f64> {
    EXAMPLES.iter().find(|e| e.id == id).map(|e| e.edition)
}

/// `exampleWorkspace`: the workspace of an example in an edition (its own when none is said);
/// none for an id the catalogue does not know.
pub fn example_workspace(id: &str, edition: Option<f64>) -> Applied<Option<Workspace>> {
    match EXAMPLES.iter().find(|example| example.id == id) {
        Some(example) => Ok(Some((example.build)(edition.unwrap_or(example.edition))?)),
        None => Ok(None),
    }
}

fn refused(what: &str) -> NotApplied {
    NotApplied::Odd(format!("the model refused a step of an example: {what}"))
}

/// What a step of an example made (a box, a line, a view), named by its place in [`Builder::made`].
#[derive(Clone, Copy)]
struct Made(usize);

/// The Overview, which is there before the first step.
const L: Made = Made(0);

/// A step: the workspace and the ids made so far, to the id it makes, if it makes one.
type Step<'s> = dyn Fn(&mut Workspace, &[String]) -> Applied<Option<String>> + 's;

/// `Builder`: a workspace made through the model's editing functions; every step must be taken.
///
/// An example is some hundred steps written out, so what a step takes there is what the examples
/// weigh in the small build: each is a plain call. The builder keeps the ids and the first step the
/// model refused, after which it takes no more; `done` tells of it.
struct Builder {
    ws: Workspace,
    made: Vec<String>,
    fault: Option<NotApplied>,
}

impl Builder {
    fn new() -> Builder {
        Builder {
            ws: Workspace::empty(),
            made: vec![ROOT_VIEW_ID.to_string()],
            fault: None,
        }
    }

    /// The workspace, where every step was taken.
    fn done(self) -> Applied<Workspace> {
        match self.fault {
            None => Ok(self.ws),
            Some(fault) => Err(fault),
        }
    }

    /// Takes a step, unless one before it was refused.
    fn take(&mut self, step: &Step) -> Made {
        if self.fault.is_none() {
            match step(&mut self.ws, &self.made) {
                Ok(Some(id)) => self.made.push(id),
                Ok(None) => {}
                Err(fault) => self.fault = Some(fault),
            }
        }
        Made(self.made.len() - 1)
    }

    /// A new object on a view at a place; `details` as JSON.
    fn add(&mut self, view: Made, kind: &str, name: &str, at: (f64, f64), details: &str) -> Made {
        self.take(&|ws, made| {
            let details = from_text(details).map_err(|_| refused(name))?;
            add(ws, &made[view.0], kind, name, at, &details).map(Some)
        })
    }

    /// An object of the model shown on another view at a place.
    fn show(&mut self, view: Made, object: Made, at: (f64, f64)) {
        self.take(&|ws, made| show(ws, &made[view.0], &made[object.0], at).map(|()| None));
    }

    /// Two objects connected on a view, with a label and a technology.
    fn link(&mut self, view: Made, from: Made, to: Made, label: &str, technology: &str) -> Made {
        self.take(&|ws, made| {
            link(
                ws,
                &made[view.0],
                &made[from.0],
                &made[to.0],
                label,
                technology,
            )
            .map(Some)
        })
    }

    /// One more view of the box a view is about, or a flow (J13).
    fn view(&mut self, like: Made, name: &str, flow: bool) -> Made {
        self.take(&|ws, made| view(ws, &made[like.0], name, flow).map(Some))
    }

    /// A step of a flow along a connection; `details` as JSON.
    fn step(&mut self, flow: Made, connection: Made, text: &str, details: &str) {
        self.take(&|ws, made| {
            let details = from_text(details).map_err(|_| refused(text))?;
            step(ws, &made[flow.0], &made[connection.0], text, &details).map(|()| None)
        });
    }

    /// Cards of a view put in a frame (J79).
    fn frame(&mut self, view: Made, cards: &[Made], name: &str, what: &str, style: Option<&str>) {
        self.take(&|ws, made| {
            let ids: Vec<&str> = cards.iter().map(|card| made[card.0].as_str()).collect();
            frame(ws, &made[view.0], &ids, name, what, style).map(|()| None)
        });
    }

    /// The Container diagram of a software system, or the Component diagram of a container.
    fn inside(&mut self, object: Made) -> Made {
        self.take(&|ws, made| {
            let id = &made[object.0];
            opened::ensure_view_inside(ws, id);
            match opened::find_view_inside(ws, id) {
                Some(view) => Ok(Some(view.id.clone())),
                None => Err(refused(id)),
            }
        })
    }

    // `CloudDrawing`: one cloud's drawing on the Overview.

    /// A service of the cloud: its icon large, its name under it.
    fn service(&mut self, name: &str, icon: &str, at: (f64, f64), description: &str) -> Made {
        self.boxed(
            "box",
            name,
            at,
            json!({ "description": description, "shape": "icon", "icons": [icon] }),
        )
    }

    fn person(&mut self, name: &str, at: (f64, f64), description: &str) -> Made {
        self.boxed("person", name, at, json!({ "description": description }))
    }

    /// Something outside the cloud that is no person: a plain box.
    fn outside(&mut self, name: &str, at: (f64, f64), description: &str) -> Made {
        self.boxed("box", name, at, json!({ "description": description }))
    }

    /// An object on the Overview.
    fn boxed(&mut self, kind: &str, name: &str, at: (f64, f64), details: Value) -> Made {
        self.take(&|ws, made| add(ws, &made[L.0], kind, name, at, &details).map(Some))
    }

    /// A frame of the cloud on the Overview.
    fn zone(&mut self, name: &str, style: &str, cards: &[Made]) {
        self.frame(L, cards, name, "", Some(style));
    }

    /// A flow of the Overview, with its cards where they stand on it.
    fn flow(&mut self, name: &str, places: &[(Made, (f64, f64))]) -> Made {
        let flow = self.view(L, name, true);
        for (object, at) in places {
            self.show(flow, *object, *at);
        }
        flow
    }
}

fn add(
    ws: &mut Workspace,
    view: &str,
    kind: &str,
    name: &str,
    at: (f64, f64),
    details: &Value,
) -> Applied<String> {
    let added = boxes::add_object(
        ws,
        view,
        Some(&json!(kind)),
        Some(&json!(name)),
        Some(details),
        PointArg::None,
        None,
    )?
    .into_owned();
    let Some(object) = added
        .model
        .objects
        .last()
        .filter(|_| added.model.objects.len() > ws.model.objects.len())
    else {
        return Err(refused(name));
    };
    let id = object.id.clone();
    *ws = added;
    move_to(ws, view, &id, at)?;
    Ok(id)
}

/// `moveObject` alone: a card to a place, its notes along.
fn move_to(ws: &mut Workspace, view: &str, id: &str, (x, y): (f64, f64)) -> Applied<()> {
    let to = json!({ "x": x, "y": y });
    if let Cow::Owned(moved) = boxes::move_object(ws, view, id, Some(&to), &[])? {
        *ws = moved;
    }
    Ok(())
}

fn show(ws: &mut Workspace, view: &str, id: &str, at: (f64, f64)) -> Applied<()> {
    let before = ws.clone();
    if let Cow::Owned(placed) = boxes::place_object(ws, view, id, PointArg::None)? {
        *ws = placed;
    }
    move_to(ws, view, id, at)?;
    if *ws == before {
        return Err(refused(id));
    }
    Ok(())
}

fn link(
    ws: &mut Workspace,
    view: &str,
    from: &str,
    to: &str,
    label: &str,
    technology: &str,
) -> Applied<String> {
    let had = ws.model.connections.len();
    let linked = boxes::connect(ws, view, from, to, Some(&json!(label)), None, None)?.into_owned();
    if linked.model.connections.len() == had {
        return Err(refused(label));
    }
    let id = linked
        .model
        .connections
        .last()
        .expect("just added")
        .id
        .clone();
    *ws = boxes::set_connection_label(&linked, &id, Some(&json!(label)), Some(&json!(technology)))?
        .into_owned();
    Ok(id)
}

fn view(ws: &mut Workspace, like: &str, name: &str, flow: bool) -> Applied<String> {
    let step = if flow {
        boxes::add_flow(ws, like, name)
    } else {
        boxes::add_view(ws, like, name, false)
    };
    let Cow::Owned(made) = step? else {
        return Err(refused(name));
    };
    *ws = made;
    Ok(ws.views.last().expect("just added").id.clone())
}

fn step(
    ws: &mut Workspace,
    flow: &str,
    connection: &str,
    text: &str,
    details: &Value,
) -> Applied<()> {
    let step = boxes::add_flow_step(
        ws,
        flow,
        connection,
        text,
        details.get("technology"),
        details.get("reverse"),
        None,
    )?
    .into_owned();
    if step == *ws {
        return Err(refused(text));
    }
    *ws = step;
    Ok(())
}

fn frame(
    ws: &mut Workspace,
    view: &str,
    ids: &[&str],
    name: &str,
    what: &str,
    style: Option<&str>,
) -> Applied<()> {
    let style = style.map(|s| json!(s));
    let step = frames::group_cards(
        ws,
        view,
        Some(&json!(ids)),
        name,
        Some(&json!(what)),
        style.as_ref(),
        None,
        None,
    )?
    .into_owned();
    if step == *ws {
        return Err(refused(name));
    }
    *ws = step;
    Ok(())
}

/// The bookshop (`bookshopExample`): a made-up online bookshop in every C4 diagram, drawn in C4
/// (J93), every edition.
fn bookshop(edition: f64) -> Applied<Workspace> {
    let ws = bookshop_views(edition)?;
    Ok(boxes::set_view_notation(&ws, ROOT_VIEW_ID, Some(&json!("c4")))?.into_owned())
}

/// 5 kinds of people, 10 software systems of its own and 7 external ones on the System Landscape,
/// the containers of two systems and the components of one container; from the second edition
/// also a flow, "Checkout" inside the Shop API, and a view "Deployment" of the Overview.
fn bookshop_views(edition: f64) -> Applied<Workspace> {
    let mut b = Builder::new();

    // People, in a row above the systems they use.
    let customer = b.add(
        L,
        "person",
        "Customer",
        (550.0, 40.0),
        r#"{"description": "Buys books and follows their orders."}"#,
    );
    let agent = b.add(
        L,
        "person",
        "Support Agent",
        (1060.0, 40.0),
        r#"{"description": "Answers customer questions."}"#,
    );
    let finance = b.add(
        L,
        "person",
        "Finance Analyst",
        (1400.0, 40.0),
        r#"{"description": "Reconciles payments and reports revenue."}"#,
    );
    let marketing = b.add(
        L,
        "person",
        "Marketing Manager",
        (1910.0, 40.0),
        r#"{"description": "Plans campaigns and reads their results."}"#,
    );
    let picker = b.add(
        L,
        "person",
        "Warehouse Worker",
        (2420.0, 40.0),
        r#"{"description": "Picks, packs and ships orders."}"#,
    );

    // The bookshop's own software systems.
    let recommendations = b.add(
        L,
        "softwareSystem",
        "Recommendations",
        (40.0, 330.0),
        r#"{"description": "Suggests books from what customers bought."}"#,
    );
    let shop = b.add(
        L,
        "softwareSystem",
        "Web Shop",
        (550.0, 330.0),
        r#"{"description": "Lets customers browse and buy books."}"#,
    );
    let support = b.add(
        L,
        "softwareSystem",
        "Support Desk",
        (1060.0, 330.0),
        r#"{"description": "Tracks customer questions until they are solved."}"#,
    );
    let analytics = b.add(
        L,
        "softwareSystem",
        "Analytics",
        (1740.0, 330.0),
        r#"{"description": "Reports on sales, stock and campaigns."}"#,
    );
    let warehouse = b.add(
        L,
        "softwareSystem",
        "Warehouse",
        (2420.0, 330.0),
        r#"{"description": "Guides picking, packing and shipping."}"#,
    );
    let accounts = b.add(
        L,
        "softwareSystem",
        "Customer Accounts",
        (210.0, 620.0),
        r#"{"description": "Holds customer profiles and signs customers in."}"#,
    );
    let orders = b.add(
        L,
        "softwareSystem",
        "Order Management",
        (890.0, 620.0),
        r#"{"description": "Takes an order from checkout to delivery."}"#,
    );
    let payments = b.add(
        L,
        "softwareSystem",
        "Payments",
        (1570.0, 660.0),
        r#"{"description": "Charges customers and records every payment."}"#,
    );
    let inventory = b.add(
        L,
        "softwareSystem",
        "Inventory",
        (550.0, 910.0),
        r#"{"description": "Knows what is in stock and where."}"#,
    );
    let notifications = b.add(
        L,
        "softwareSystem",
        "Notifications",
        (890.0, 910.0),
        r#"{"description": "Sends e-mails and text messages to customers."}"#,
    );

    // Systems of other companies.
    let ads = b.add(
        L,
        "softwareSystem",
        "Ad Network",
        (1910.0, 620.0),
        r#"{"description": "Shows adverts to chosen audiences.", "external": true}"#,
    );
    let sign_in = b.add(L, "softwareSystem", "Sign-in Provider", (40.0, 910.0), r#"{"description": "Lets people sign in with an account they already have.", "external": true}"#);
    let tax = b.add(
        L,
        "softwareSystem",
        "Tax Service",
        (1230.0, 910.0),
        r#"{"description": "Works out the sales tax for each country.", "external": true}"#,
    );
    let cards = b.add(
        L,
        "softwareSystem",
        "Card Processor",
        (1570.0, 950.0),
        r#"{"description": "Authorises and settles card payments.", "external": true}"#,
    );
    let carrier = b.add(
        L,
        "softwareSystem",
        "Shipping Carrier",
        (2080.0, 910.0),
        r#"{"description": "Delivers parcels and reports where they are.", "external": true}"#,
    );
    let mail = b.add(
        L,
        "softwareSystem",
        "E-mail Provider",
        (720.0, 1200.0),
        r#"{"description": "Delivers e-mail.", "external": true}"#,
    );
    let sms = b.add(
        L,
        "softwareSystem",
        "SMS Gateway",
        (1060.0, 1200.0),
        r#"{"description": "Delivers text messages.", "external": true}"#,
    );

    b.link(L, customer, support, "Asks for help through", "");
    b.link(L, agent, support, "Answers questions in", "");
    b.link(L, picker, warehouse, "Picks and packs orders with", "");
    b.link(L, marketing, analytics, "Reads campaign results in", "");
    b.link(L, finance, analytics, "Reads sales reports in", "");
    b.link(L, finance, payments, "Reconciles payments in", "");
    b.link(L, shop, recommendations, "Gets suggestions from", "gRPC");
    b.link(L, shop, inventory, "Checks stock in", "HTTPS/JSON");
    b.link(L, orders, inventory, "Reserves stock in", "HTTPS/JSON");
    b.link(L, orders, warehouse, "Sends orders to pick to", "Kafka");
    b.link(
        L,
        orders,
        notifications,
        "Asks for order updates from",
        "Kafka",
    );
    b.link(L, orders, tax, "Gets tax amounts from", "HTTPS/JSON");
    b.link(L, orders, analytics, "Publishes order events to", "Kafka");
    b.link(L, payments, cards, "Authorises cards with", "HTTPS/JSON");
    b.link(
        L,
        accounts,
        sign_in,
        "Verifies sign-ins with",
        "OpenID Connect",
    );
    b.link(L, notifications, mail, "Sends e-mails through", "SMTP");
    b.link(
        L,
        notifications,
        sms,
        "Sends text messages through",
        "HTTPS/JSON",
    );
    b.link(L, warehouse, carrier, "Books shipments with", "HTTPS/XML");
    b.link(L, carrier, orders, "Reports tracking events to", "Webhook");
    b.link(L, support, orders, "Looks up orders in", "HTTPS/JSON");
    b.link(L, support, accounts, "Looks up customers in", "HTTPS/JSON");
    b.link(L, analytics, ads, "Uploads audiences to", "HTTPS/JSON");
    b.link(
        L,
        recommendations,
        orders,
        "Reads past orders from",
        "HTTPS/JSON",
    );

    // Container diagram of the Web Shop.
    let in_shop = b.inside(shop);
    b.show(in_shop, customer, (550.0, 40.0));
    let spa = b.add(
        in_shop,
        "container",
        "Single-Page App",
        (210.0, 330.0),
        r#"{"technology": "Vue 3", "description": "Shows the shop in the browser."}"#,
    );
    let mobile = b.add(in_shop, "container", "Mobile App", (890.0, 330.0), r#"{"technology": "Kotlin, Swift", "description": "Shows the shop on phones and tablets."}"#);
    let api = b.add(in_shop, "container", "Shop API", (550.0, 620.0), r#"{"technology": "Node.js", "description": "Serves the catalogue, the basket and checkout."}"#);
    let products = b.add(
        in_shop,
        "container",
        "Product Database",
        (210.0, 910.0),
        r#"{"technology": "PostgreSQL", "description": "Stores books, prices and reviews."}"#,
    );
    let search = b.add(
        in_shop,
        "container",
        "Search Index",
        (550.0, 910.0),
        r#"{"technology": "OpenSearch", "description": "Finds books by title, author and topic."}"#,
    );
    let baskets = b.add(
        in_shop,
        "container",
        "Basket Cache",
        (890.0, 910.0),
        r#"{"technology": "Redis", "description": "Keeps open baskets for a week."}"#,
    );
    b.show(in_shop, accounts, (-110.0, 620.0));
    b.show(in_shop, orders, (1220.0, 620.0));
    b.show(in_shop, payments, (1400.0, 910.0));
    b.link(in_shop, customer, spa, "Shops in", "");
    b.link(in_shop, customer, mobile, "Shops in", "");
    b.link(
        in_shop,
        spa,
        api,
        "Loads pages and sends orders through",
        "HTTPS/JSON",
    );
    b.link(
        in_shop,
        mobile,
        api,
        "Loads pages and sends orders through",
        "HTTPS/JSON",
    );

    // Component diagram of the Shop API.
    let in_api = b.inside(api);
    let guard = b.add(in_api, "component", "Sign-in Guard", (40.0, 40.0), r#"{"technology": "TypeScript", "description": "Lets only signed-in customers check out."}"#);
    let catalogue = b.add(
        in_api,
        "component",
        "Catalogue",
        (380.0, 40.0),
        r#"{"technology": "TypeScript", "description": "Lists and searches books."}"#,
    );
    let basket = b.add(
        in_api,
        "component",
        "Basket",
        (720.0, 40.0),
        r#"{"technology": "TypeScript", "description": "Keeps what a customer wants to buy."}"#,
    );
    let checkout = b.add(
        in_api,
        "component",
        "Checkout",
        (1060.0, 40.0),
        r#"{"technology": "TypeScript", "description": "Turns a basket into a paid order."}"#,
    );
    b.show(in_api, accounts, (40.0, 330.0));
    b.show(in_api, products, (380.0, 330.0));
    b.show(in_api, search, (720.0, 330.0));
    b.show(in_api, baskets, (1060.0, 330.0));
    b.show(in_api, orders, (1400.0, 40.0));
    b.show(in_api, payments, (1400.0, 330.0));
    b.link(
        in_api,
        guard,
        accounts,
        "Checks sign-ins with",
        "OpenID Connect",
    );
    b.link(
        in_api,
        catalogue,
        products,
        "Reads books and prices from",
        "SQL",
    );
    b.link(in_api, catalogue, search, "Searches books in", "HTTPS/JSON");
    let keeps_baskets = b.link(in_api, basket, baskets, "Keeps baskets in", "RESP");
    let reads_basket = b.link(in_api, checkout, basket, "Reads the basket from", "");
    let places_orders = b.link(in_api, checkout, orders, "Places orders in", "HTTPS/JSON");
    let starts_payments = b.link(
        in_api,
        checkout,
        payments,
        "Starts payments in",
        "HTTPS/JSON",
    );

    // Container diagram of Order Management.
    let in_orders = b.inside(orders);
    let order_api = b.add(
        in_orders,
        "container",
        "Order API",
        (210.0, 40.0),
        r#"{"technology": "Kotlin", "description": "Accepts and changes orders."}"#,
    );
    let worker = b.add(in_orders, "container", "Fulfilment Worker", (890.0, 40.0), r#"{"technology": "Kotlin", "description": "Moves each order through picking and shipping."}"#);
    let order_db = b.add(
        in_orders,
        "container",
        "Order Database",
        (210.0, 330.0),
        r#"{"technology": "PostgreSQL", "description": "Stores orders and their history."}"#,
    );
    let events = b.add(
        in_orders,
        "container",
        "Order Events",
        (550.0, 330.0),
        r#"{"technology": "Kafka topic", "description": "Carries every change of an order."}"#,
    );
    b.link(in_orders, order_api, order_db, "Stores orders in", "SQL");
    b.link(
        in_orders,
        order_api,
        events,
        "Publishes order changes to",
        "Kafka",
    );
    b.link(
        in_orders,
        worker,
        events,
        "Reads order changes from",
        "Kafka",
    );

    if edition < 2.0 {
        return b.done();
    }

    // The flow "Checkout" inside the Shop API: what happens when a customer pays for a basket,
    // along connections the model has. The box's frame is around "Basket" and "Checkout"; what
    // stands outside it keeps the gap to the frame.
    let checkout_flow = b.view(in_api, "Checkout", true);
    b.show(checkout_flow, basket, (40.0, 40.0));
    b.show(checkout_flow, checkout, (380.0, 40.0));
    b.show(checkout_flow, orders, (720.0, 40.0));
    b.show(checkout_flow, baskets, (40.0, 330.0));
    b.show(checkout_flow, payments, (380.0, 330.0));
    b.step(checkout_flow, reads_basket, "Reads the basket", r#"{}"#);
    b.step(
        checkout_flow,
        keeps_baskets,
        "Loads the basket",
        r#"{"technology": "RESP"}"#,
    );
    b.step(
        checkout_flow,
        starts_payments,
        "Starts the payment",
        r#"{"technology": "HTTPS/JSON"}"#,
    );
    b.step(
        checkout_flow,
        starts_payments,
        "Confirms the payment",
        r#"{"reverse": true}"#,
    );
    b.step(
        checkout_flow,
        places_orders,
        "Places the order",
        r#"{"technology": "HTTPS/JSON"}"#,
    );

    // A deployment diagram of the live Web Shop, as a view of the Overview: its containers placed
    // as their instances, in frames for the deployment nodes, nested; and a load balancer, an
    // infrastructure node, which stands on this view only. Far enough apart for the labels of the
    // lines to stand between the frames, and no wider than high, clear of the key when fitted.
    let deployment = b.view(L, "Deployment", false);
    let balancer = b.add(deployment, "infrastructureNode", "Load Balancer", (40.0, 200.0), r#"{"technology": "AWS ALB", "description": "Spreads the requests of browsers and apps over the copies of the API."}"#);
    b.show(deployment, api, (520.0, 200.0));
    b.show(deployment, products, (40.0, 520.0));
    b.link(deployment, balancer, api, "Forwards requests to", "HTTPS");
    b.frame(
        deployment,
        &[api],
        "Amazon EKS",
        "Deployment Node: Kubernetes",
        Some("k8sCluster"),
    );
    b.frame(
        deployment,
        &[products],
        "Amazon RDS",
        "Deployment Node: PostgreSQL",
        None,
    );
    b.frame(
        deployment,
        &[balancer, api, products],
        "eu-central-1",
        "Deployment Node: Region",
        Some("awsRegion"),
    );
    b.frame(
        deployment,
        &[balancer, api, products],
        "Amazon Web Services",
        "Deployment Node",
        Some("awsCloud"),
    );

    b.done()
}

/// A web shop on Amazon ECS behind an Application Load Balancer, in two Availability Zones of a
/// VPC, each with a public subnet, a subnet for the app and one for the data: RDS with a standby
/// and ElastiCache with a replica. CloudFront in front, with the static files in S3.
fn aws_three_tier() -> Applied<Workspace> {
    let mut b = Builder::new();
    let customer = b.person(
        "Customer",
        (1100.0, 40.0),
        "Buys in the web shop with a browser.",
    );
    let dns = b.service(
        "Route 53",
        "aws-amazon-route-53",
        (80.0, 320.0),
        "Answers for the shop's domain name.",
    );
    let cdn = b.service(
        "CloudFront",
        "aws-amazon-cloudfront",
        (80.0, 620.0),
        "Serves the shop from the edge, close to each customer.",
    );
    let assets = b.service(
        "S3 static files",
        "aws-amazon-simple-storage-service",
        (420.0, 620.0),
        "Keeps the images, styles and scripts of the shop.",
    );
    let images = b.service(
        "ECR images",
        "aws-amazon-elastic-container-registry",
        (420.0, 920.0),
        "Keeps the container images of the web app.",
    );
    let watch = b.service(
        "CloudWatch",
        "aws-amazon-cloudwatch",
        (420.0, 1220.0),
        "Collects the logs and metrics and raises alarms.",
    );
    let alb = b.service(
        "Application Load Balancer",
        "aws-res-elastic-load-balancing-application-load-balancer",
        (1260.0, 320.0),
        "Spreads the requests over the tasks in both zones.",
    );
    let nat_a = b.service(
        "NAT gateway (a)",
        "aws-res-amazon-vpc-nat-gateway",
        (760.0, 560.0),
        "Lets the tasks of zone a reach the internet.",
    );
    let nat_b = b.service(
        "NAT gateway (b)",
        "aws-res-amazon-vpc-nat-gateway",
        (1440.0, 560.0),
        "Lets the tasks of zone b reach the internet.",
    );
    let web_a = b.service(
        "ECS web tasks (a)",
        "aws-aws-fargate",
        (760.0, 860.0),
        "The web app on Fargate in zone a.",
    );
    let web_b = b.service(
        "ECS web tasks (b)",
        "aws-aws-fargate",
        (1440.0, 860.0),
        "The web app on Fargate in zone b.",
    );
    let db = b.service(
        "RDS primary",
        "aws-amazon-rds",
        (760.0, 1160.0),
        "PostgreSQL: products, customers and orders.",
    );
    let standby = b.service(
        "RDS standby",
        "aws-amazon-rds",
        (1440.0, 1160.0),
        "Takes over when the primary fails.",
    );
    let cache = b.service(
        "ElastiCache primary",
        "aws-amazon-elasticache",
        (1080.0, 1160.0),
        "Redis: sessions and baskets.",
    );
    let replica = b.service(
        "ElastiCache replica",
        "aws-amazon-elasticache",
        (1760.0, 1160.0),
        "A copy of the cache in the other zone.",
    );

    let lookup = b.link(L, customer, dns, "Looks up the shop's address in", "DNS");
    let opens = b.link(L, customer, cdn, "Opens the shop through", "HTTPS");
    b.link(L, cdn, assets, "Gets images and scripts from", "HTTPS");
    let forwards = b.link(L, cdn, alb, "Forwards page and API requests to", "HTTPS");
    let to_a = b.link(L, alb, web_a, "Spreads requests over", "HTTP");
    b.link(L, alb, web_b, "Spreads requests over", "HTTP");
    let reads_a = b.link(L, web_a, db, "Reads from and writes to", "SQL");
    b.link(L, web_b, db, "Reads from and writes to", "SQL");
    let session_a = b.link(L, web_a, cache, "Keeps sessions in", "RESP");
    b.link(L, web_b, cache, "Keeps sessions in", "RESP");
    b.link(
        L,
        db,
        standby,
        "Copies every write to",
        "Synchronous replication",
    );
    b.link(L, cache, replica, "Copies to", "Asynchronous replication");
    b.link(
        L,
        web_a,
        nat_a,
        "Calls the payment provider through",
        "HTTPS",
    );
    b.link(
        L,
        web_b,
        nat_b,
        "Calls the payment provider through",
        "HTTPS",
    );
    b.link(L, web_a, images, "Pulls its image from", "HTTPS");
    b.link(L, web_b, images, "Pulls its image from", "HTTPS");
    b.link(L, web_a, watch, "Sends logs and metrics to", "HTTPS");
    b.link(L, web_b, watch, "Sends logs and metrics to", "HTTPS");

    b.zone("Public subnet a", "awsPublicSubnet", &[nat_a]);
    b.zone("App subnet a", "awsPrivateSubnet", &[web_a]);
    b.zone("Data subnet a", "awsPrivateSubnet", &[db, cache]);
    b.zone(
        "eu-central-1a",
        "awsAvailabilityZone",
        &[nat_a, web_a, db, cache],
    );
    b.zone("Public subnet b", "awsPublicSubnet", &[nat_b]);
    b.zone("App subnet b", "awsPrivateSubnet", &[web_b]);
    b.zone("Data subnet b", "awsPrivateSubnet", &[standby, replica]);
    b.zone(
        "eu-central-1b",
        "awsAvailabilityZone",
        &[nat_b, web_b, standby, replica],
    );
    b.zone(
        "shop-vpc",
        "awsVpc",
        &[alb, nat_a, web_a, db, cache, nat_b, web_b, standby, replica],
    );
    b.zone(
        "eu-central-1",
        "awsRegion",
        &[
            assets, images, watch, alb, nat_a, web_a, db, cache, nat_b, web_b, standby, replica,
        ],
    );
    b.zone(
        "AWS Cloud",
        "awsCloud",
        &[
            dns, cdn, assets, images, watch, alb, nat_a, web_a, db, cache, nat_b, web_b, standby,
            replica,
        ],
    );

    let flow = b.flow(
        "Page request",
        &[
            (customer, (40.0, 40.0)),
            (dns, (380.0, 40.0)),
            (cdn, (40.0, 330.0)),
            (alb, (380.0, 330.0)),
            (web_a, (720.0, 330.0)),
            (cache, (720.0, 620.0)),
            (db, (1060.0, 330.0)),
        ],
    );
    b.step(
        flow,
        lookup,
        "Looks up the shop's address",
        r#"{"technology": "DNS"}"#,
    );
    b.step(flow, opens, "Asks for a page", r#"{"technology": "HTTPS"}"#);
    b.step(
        flow,
        forwards,
        "Forwards the request",
        r#"{"technology": "HTTPS"}"#,
    );
    b.step(
        flow,
        to_a,
        "Hands it to a task",
        r#"{"technology": "HTTP"}"#,
    );
    b.step(
        flow,
        session_a,
        "Reads the session",
        r#"{"technology": "RESP"}"#,
    );
    b.step(
        flow,
        reads_a,
        "Reads the products",
        r#"{"technology": "SQL"}"#,
    );
    b.step(flow, opens, "Returns the page", r#"{"reverse": true}"#);
    b.done()
}

/// An order API without servers: a single-page app from S3 through CloudFront, sign-in with
/// Cognito, API Gateway and Lambda in front of DynamoDB, and the orders carried on through
/// EventBridge and SQS to a second function that sends the confirmation with SES.
fn aws_serverless() -> Applied<Workspace> {
    let mut b = Builder::new();
    let user = b.person(
        "User",
        (740.0, 40.0),
        "Orders with the web app in a browser.",
    );
    let cdn = b.service(
        "CloudFront",
        "aws-amazon-cloudfront",
        (80.0, 340.0),
        "Serves the web app from the edge.",
    );
    let site = b.service(
        "S3 web app",
        "aws-amazon-simple-storage-service",
        (420.0, 340.0),
        "Keeps the files of the single-page app.",
    );
    let api = b.service(
        "API Gateway",
        "aws-amazon-api-gateway",
        (740.0, 340.0),
        "The HTTP API of the orders.",
    );
    let cognito = b.service(
        "Cognito",
        "aws-amazon-cognito",
        (1060.0, 340.0),
        "Signs users in and gives out their tokens.",
    );
    let place = b.service(
        "Orders function",
        "aws-aws-lambda",
        (740.0, 640.0),
        "Lambda: checks and stores a new order.",
    );
    let table = b.service(
        "Orders table",
        "aws-amazon-dynamodb",
        (1060.0, 640.0),
        "DynamoDB: every order and its status.",
    );
    let bus = b.service(
        "Event bus",
        "aws-amazon-eventbridge",
        (1380.0, 640.0),
        "EventBridge: routes the events of the orders.",
    );
    let queue = b.service(
        "Order queue",
        "aws-amazon-simple-queue-service",
        (1380.0, 940.0),
        "SQS: holds the orders until they are fulfilled.",
    );
    let fulfil = b.service(
        "Fulfilment function",
        "aws-aws-lambda",
        (1060.0, 940.0),
        "Lambda: fulfils an order and says so.",
    );
    let mail = b.service(
        "SES",
        "aws-amazon-simple-email-service",
        (740.0, 940.0),
        "Sends the confirmation e-mails.",
    );

    b.link(L, user, cdn, "Opens the app through", "HTTPS");
    b.link(L, cdn, site, "Gets the app from", "HTTPS");
    b.link(L, user, cognito, "Signs in with", "OAuth 2.0");
    let sends = b.link(L, user, api, "Sends orders to", "HTTPS/JSON");
    let checks = b.link(L, api, cognito, "Checks tokens with", "JWT");
    let invokes = b.link(L, api, place, "Invokes", "");
    let stores = b.link(L, place, table, "Stores orders in", "AWS SDK");
    let publishes = b.link(L, place, bus, "Publishes OrderPlaced to", "AWS SDK");
    let routes = b.link(L, bus, queue, "Routes order events to", "");
    let triggers = b.link(L, queue, fulfil, "Triggers", "");
    b.link(L, fulfil, table, "Updates the status in", "AWS SDK");
    let confirms = b.link(L, fulfil, mail, "Sends confirmations through", "AWS SDK");

    b.zone(
        "eu-west-1",
        "awsRegion",
        &[site, api, cognito, place, table, bus, queue, fulfil, mail],
    );
    b.zone(
        "AWS Cloud",
        "awsCloud",
        &[
            cdn, site, api, cognito, place, table, bus, queue, fulfil, mail,
        ],
    );

    let flow = b.flow(
        "Place an order",
        &[
            (user, (40.0, 40.0)),
            (api, (380.0, 40.0)),
            (cognito, (720.0, 40.0)),
            (table, (40.0, 330.0)),
            (place, (380.0, 330.0)),
            (bus, (720.0, 330.0)),
            (mail, (40.0, 620.0)),
            (fulfil, (380.0, 620.0)),
            (queue, (720.0, 620.0)),
        ],
    );
    b.step(
        flow,
        sends,
        "Sends the order",
        r#"{"technology": "HTTPS/JSON"}"#,
    );
    b.step(flow, checks, "Checks the token", r#"{"technology": "JWT"}"#);
    b.step(flow, invokes, "Invokes the function", r#"{}"#);
    b.step(flow, stores, "Stores the order", r#"{}"#);
    b.step(flow, publishes, "Publishes OrderPlaced", r#"{}"#);
    b.step(flow, routes, "Routes the event", r#"{}"#);
    b.step(flow, triggers, "Starts the fulfilment", r#"{}"#);
    b.step(flow, confirms, "Sends the confirmation", r#"{}"#);
    b.done()
}

/// A data lake for click events: Kinesis and Firehose bring them into a raw zone in S3, Glue
/// cleans them into a curated zone and keeps the tables in its catalogue, Lake Formation says
/// who may read them, Athena queries them and Managed Grafana shows the dashboards.
fn aws_data_lake() -> Applied<Workspace> {
    let mut b = Builder::new();
    let apps = b.outside(
        "Apps and devices",
        (80.0, 340.0),
        "The web shop and the mobile apps, which send what users click.",
    );
    let analyst = b.person(
        "Analyst",
        (80.0, 640.0),
        "Reads the dashboards and asks new questions.",
    );
    let stream = b.service(
        "Kinesis stream",
        "aws-amazon-kinesis-data-streams",
        (420.0, 340.0),
        "Takes in the click events as they come.",
    );
    let firehose = b.service(
        "Firehose",
        "aws-amazon-data-firehose",
        (740.0, 340.0),
        "Collects the events into files every few minutes.",
    );
    let raw = b.service(
        "S3 raw zone",
        "aws-amazon-simple-storage-service",
        (1060.0, 340.0),
        "The events as they came, partitioned by hour.",
    );
    let etl = b.service(
        "Glue ETL jobs",
        "aws-aws-glue",
        (1380.0, 340.0),
        "Clean, join and deduplicate the events.",
    );
    let grafana = b.service(
        "Managed Grafana",
        "aws-amazon-managed-grafana",
        (420.0, 640.0),
        "The dashboards of the analysts.",
    );
    let athena = b.service(
        "Athena",
        "aws-amazon-athena",
        (740.0, 640.0),
        "Answers SQL over the files in S3.",
    );
    let catalog = b.service(
        "Glue Data Catalog",
        "aws-res-aws-glue-data-catalog",
        (1060.0, 640.0),
        "Knows the tables and where their files are.",
    );
    let curated = b.service(
        "S3 curated zone",
        "aws-amazon-simple-storage-service",
        (1380.0, 640.0),
        "Clean tables, ready to query.",
    );
    let governance = b.service(
        "Lake Formation",
        "aws-aws-lake-formation",
        (1060.0, 940.0),
        "Says who may read which tables and columns.",
    );

    let sends_clicks = b.link(L, apps, stream, "Send click events to", "HTTPS");
    let feeds = b.link(L, stream, firehose, "Feeds", "");
    let writes_raw = b.link(L, firehose, raw, "Writes batches to", "Parquet");
    let reads_raw = b.link(L, etl, raw, "Reads raw events from", "");
    let writes_clean = b.link(L, etl, curated, "Writes clean tables to", "Parquet");
    b.link(L, etl, catalog, "Registers tables in", "");
    b.link(L, athena, catalog, "Looks up tables in", "");
    let queries = b.link(L, athena, curated, "Queries", "SQL");
    let asks = b.link(L, grafana, athena, "Runs queries through", "SQL");
    let reads = b.link(L, analyst, grafana, "Reads dashboards in", "HTTPS");
    b.link(L, governance, catalog, "Grants access to tables in", "");

    b.zone(
        "us-east-1",
        "awsRegion",
        &[
            stream, firehose, raw, etl, grafana, athena, catalog, curated, governance,
        ],
    );
    b.zone(
        "AWS Cloud",
        "awsCloud",
        &[
            stream, firehose, raw, etl, grafana, athena, catalog, curated, governance,
        ],
    );

    let flow = b.flow(
        "Click to dashboard",
        &[
            (apps, (40.0, 40.0)),
            (stream, (380.0, 40.0)),
            (firehose, (720.0, 40.0)),
            (raw, (1060.0, 40.0)),
            (etl, (1060.0, 330.0)),
            (curated, (720.0, 330.0)),
            (athena, (380.0, 330.0)),
            (grafana, (380.0, 620.0)),
            (analyst, (40.0, 620.0)),
        ],
    );
    b.step(
        flow,
        sends_clicks,
        "Sends a click event",
        r#"{"technology": "HTTPS"}"#,
    );
    b.step(flow, feeds, "Passes it on", r#"{}"#);
    b.step(
        flow,
        writes_raw,
        "Writes it in a batch",
        r#"{"technology": "Parquet"}"#,
    );
    b.step(flow, reads_raw, "Reads the new batch", r#"{}"#);
    b.step(
        flow,
        writes_clean,
        "Writes the clean rows",
        r#"{"technology": "Parquet"}"#,
    );
    b.step(flow, reads, "Opens a dashboard", r#"{}"#);
    b.step(flow, asks, "Runs its queries", r#"{"technology": "SQL"}"#);
    b.step(flow, queries, "Reads the rows", r#"{"technology": "SQL"}"#);
    b.done()
}

/// A web app on Cloud Run behind a global load balancer with Cloud CDN, with Cloud SQL and
/// Memorystore in a VPC network, jobs over Pub/Sub to a second service, and its secrets in
/// Secret Manager.
fn gcp_cloud_run() -> Applied<Workspace> {
    let mut b = Builder::new();
    let user = b.person("User", (440.0, 40.0), "Uses the web app in a browser.");
    let lb = b.service(
        "Cloud Load Balancing",
        "gcp-cloud-load-balancing",
        (80.0, 340.0),
        "One global address for the app, with its certificate.",
    );
    let cdn = b.service(
        "Cloud CDN",
        "gcp-cloud-cdn",
        (80.0, 640.0),
        "Caches what the app serves, close to the users.",
    );
    let assets = b.service(
        "Cloud Storage assets",
        "gcp-cloud-storage",
        (80.0, 940.0),
        "Keeps the images, styles and scripts.",
    );
    let web = b.service(
        "Cloud Run web",
        "gcp-cloud-run",
        (440.0, 400.0),
        "The web app, as many instances as it needs.",
    );
    let worker = b.service(
        "Cloud Run worker",
        "gcp-cloud-run",
        (760.0, 400.0),
        "Does the slow work: reports, exports, e-mails.",
    );
    let sql = b.service(
        "Cloud SQL",
        "gcp-cloud-sql",
        (440.0, 760.0),
        "PostgreSQL: the app's data, on a private address.",
    );
    let memory = b.service(
        "Memorystore",
        "gcp-memorystore",
        (760.0, 760.0),
        "Redis: sessions and caches.",
    );
    let jobs = b.service(
        "Pub/Sub jobs",
        "gcp-pubsub",
        (1100.0, 400.0),
        "Carries the jobs from the web app to the worker.",
    );
    let secrets = b.service(
        "Secret Manager",
        "gcp-secret-manager",
        (1100.0, 760.0),
        "Keeps the database password and the API keys.",
    );

    let asks = b.link(L, user, lb, "Opens the app through", "HTTPS");
    let caches = b.link(L, lb, cdn, "Caches responses in", "");
    b.link(L, lb, assets, "Serves images and scripts from", "HTTPS");
    let forwards = b.link(L, lb, web, "Forwards requests to", "HTTPS");
    let reads = b.link(L, web, sql, "Reads from and writes to", "SQL");
    let session = b.link(L, web, memory, "Keeps sessions in", "RESP");
    let queues = b.link(L, web, jobs, "Publishes jobs to", "gRPC");
    let pushes = b.link(L, jobs, worker, "Pushes jobs to", "HTTPS");
    b.link(L, worker, sql, "Writes results to", "SQL");
    b.link(L, web, secrets, "Reads the database password from", "gRPC");

    b.zone("private-subnet", "gcpSubnet", &[sql, memory]);
    b.zone("shop-vpc", "gcpVpc", &[sql, memory]);
    b.zone("europe-west3", "gcpRegion", &[web, worker, sql, memory]);
    b.zone(
        "shop-prod",
        "gcpProject",
        &[lb, cdn, assets, web, worker, sql, memory, jobs, secrets],
    );

    let flow = b.flow(
        "Page request",
        &[
            (user, (40.0, 40.0)),
            (lb, (380.0, 40.0)),
            (cdn, (720.0, 40.0)),
            (memory, (40.0, 330.0)),
            (web, (380.0, 330.0)),
            (jobs, (720.0, 330.0)),
            (sql, (380.0, 620.0)),
            (worker, (720.0, 620.0)),
        ],
    );
    b.step(flow, asks, "Asks for a page", r#"{"technology": "HTTPS"}"#);
    b.step(flow, caches, "Looks for a cached copy", r#"{}"#);
    b.step(
        flow,
        forwards,
        "Forwards the request",
        r#"{"technology": "HTTPS"}"#,
    );
    b.step(
        flow,
        session,
        "Reads the session",
        r#"{"technology": "RESP"}"#,
    );
    b.step(flow, reads, "Reads the data", r#"{"technology": "SQL"}"#);
    b.step(flow, queues, "Queues a job", r#"{"technology": "gRPC"}"#);
    b.step(flow, pushes, "Pushes the job", r#"{"technology": "HTTPS"}"#);
    b.done()
}

/// A shop of microservices on GKE: a cluster in a subnet of a VPC network, its services in two
/// namespaces, behind a load balancer; Cloud SQL and Memorystore in the region, the order events
/// on Pub/Sub, the images built by Cloud Build into Artifact Registry.
fn gcp_gke() -> Applied<Workspace> {
    let mut b = Builder::new();
    let user = b.person("User", (480.0, 40.0), "Shops in a browser.");
    let lb = b.service(
        "Cloud Load Balancing",
        "gcp-cloud-load-balancing",
        (80.0, 440.0),
        "The Ingress of the cluster: one global address.",
    );
    let registry = b.service(
        "Artifact Registry",
        "gcp-artifact-registry",
        (80.0, 740.0),
        "Keeps the container images of the services.",
    );
    let build = b.service(
        "Cloud Build",
        "gcp-cloud-build",
        (80.0, 1040.0),
        "Builds and tests every change.",
    );
    let frontend = b.service(
        "frontend",
        "gcp-google-kubernetes-engine",
        (480.0, 520.0),
        "Deployment: renders the shop's pages.",
    );
    let catalog = b.service(
        "catalog",
        "gcp-google-kubernetes-engine",
        (800.0, 520.0),
        "Deployment: lists and searches the products.",
    );
    let cart = b.service(
        "cart",
        "gcp-google-kubernetes-engine",
        (1120.0, 520.0),
        "Deployment: keeps the baskets.",
    );
    let checkout = b.service(
        "checkout",
        "gcp-google-kubernetes-engine",
        (480.0, 820.0),
        "Deployment: turns a basket into an order.",
    );
    let payment = b.service(
        "payment",
        "gcp-google-kubernetes-engine",
        (800.0, 820.0),
        "Deployment: charges the card.",
    );
    let sql = b.service(
        "Cloud SQL",
        "gcp-cloud-sql",
        (1500.0, 520.0),
        "PostgreSQL: products, orders and payments.",
    );
    let memory = b.service(
        "Memorystore",
        "gcp-memorystore",
        (1500.0, 820.0),
        "Redis: the baskets.",
    );
    let events = b.service(
        "Pub/Sub orders",
        "gcp-pubsub",
        (1840.0, 670.0),
        "Carries the events of the orders to whoever needs them.",
    );

    let buys = b.link(L, user, lb, "Opens the shop through", "HTTPS");
    let forwards = b.link(L, lb, frontend, "Forwards requests to", "HTTPS");
    b.link(L, frontend, catalog, "Lists products with", "gRPC");
    b.link(L, frontend, cart, "Keeps baskets with", "gRPC");
    let places = b.link(L, frontend, checkout, "Places orders with", "gRPC");
    let charges = b.link(L, checkout, payment, "Charges cards with", "gRPC");
    let empties = b.link(L, checkout, cart, "Empties the basket in", "gRPC");
    b.link(L, catalog, sql, "Reads products from", "SQL");
    b.link(L, cart, memory, "Keeps baskets in", "RESP");
    let records = b.link(L, payment, sql, "Records payments in", "SQL");
    let publishes = b.link(L, checkout, events, "Publishes OrderPlaced to", "gRPC");
    b.link(L, build, registry, "Pushes images to", "HTTPS");

    b.zone("shop", "k8sNamespace", &[frontend, catalog, cart]);
    b.zone("payments", "k8sNamespace", &[checkout, payment]);
    b.zone(
        "shop-cluster",
        "k8sCluster",
        &[frontend, catalog, cart, checkout, payment],
    );
    b.zone(
        "gke-subnet",
        "gcpSubnet",
        &[frontend, catalog, cart, checkout, payment],
    );
    b.zone(
        "shop-vpc",
        "gcpVpc",
        &[frontend, catalog, cart, checkout, payment],
    );
    b.zone(
        "europe-west1",
        "gcpRegion",
        &[frontend, catalog, cart, checkout, payment, sql, memory],
    );
    b.zone(
        "shop-prod",
        "gcpProject",
        &[
            lb, registry, build, frontend, catalog, cart, checkout, payment, sql, memory, events,
        ],
    );

    let flow = b.flow(
        "Checkout",
        &[
            (user, (40.0, 40.0)),
            (lb, (380.0, 40.0)),
            (frontend, (720.0, 40.0)),
            (payment, (380.0, 330.0)),
            (checkout, (720.0, 330.0)),
            (cart, (1060.0, 330.0)),
            (sql, (380.0, 620.0)),
            (events, (720.0, 620.0)),
        ],
    );
    b.step(flow, buys, "Presses Buy", r#"{"technology": "HTTPS"}"#);
    b.step(
        flow,
        forwards,
        "Forwards the request",
        r#"{"technology": "HTTPS"}"#,
    );
    b.step(
        flow,
        places,
        "Places the order",
        r#"{"technology": "gRPC"}"#,
    );
    b.step(
        flow,
        charges,
        "Charges the card",
        r#"{"technology": "gRPC"}"#,
    );
    b.step(
        flow,
        records,
        "Records the payment",
        r#"{"technology": "SQL"}"#,
    );
    b.step(
        flow,
        empties,
        "Empties the basket",
        r#"{"technology": "gRPC"}"#,
    );
    b.step(
        flow,
        publishes,
        "Publishes OrderPlaced",
        r#"{"technology": "gRPC"}"#,
    );
    b.done()
}

/// An analytics pipeline: events over Pub/Sub, streamed by Dataflow into BigQuery and archived in
/// Cloud Storage, models run daily by Cloud Composer, forecasts trained in Vertex AI, the tables
/// described in Data Catalog, and the dashboards in Looker Studio.
fn gcp_analytics() -> Applied<Workspace> {
    let mut b = Builder::new();
    let apps = b.outside(
        "Apps and devices",
        (80.0, 340.0),
        "The web shop and the mobile apps, which send what users do.",
    );
    let analyst = b.person(
        "Analyst",
        (1700.0, 340.0),
        "Reads the dashboards and the forecasts.",
    );
    let events = b.service(
        "Pub/Sub events",
        "gcp-pubsub",
        (420.0, 340.0),
        "Takes in the events as they come.",
    );
    let dataflow = b.service(
        "Dataflow",
        "gcp-dataflow",
        (740.0, 340.0),
        "A streaming pipeline: cleans the events and adds to them.",
    );
    let bigquery = b.service(
        "BigQuery",
        "gcp-bigquery",
        (1060.0, 340.0),
        "The warehouse: every event and the models made of them.",
    );
    let archive = b.service(
        "Cloud Storage archive",
        "gcp-cloud-storage",
        (740.0, 640.0),
        "Keeps the raw events for years, cheaply.",
    );
    let composer = b.service(
        "Cloud Composer",
        "gcp-cloud-composer",
        (1060.0, 640.0),
        "Airflow: runs the daily models in order.",
    );
    let vertex = b.service(
        "Vertex AI",
        "gcp-vertexai",
        (1060.0, 940.0),
        "Trains the sales forecasts.",
    );
    let looker = b.service(
        "Looker Studio",
        "gcp-data-studio",
        (1380.0, 340.0),
        "The dashboards.",
    );
    let tables = b.service(
        "Data Catalog",
        "gcp-data-catalog",
        (1380.0, 640.0),
        "Says what each table holds and who owns it.",
    );

    let sends = b.link(L, apps, events, "Send events to", "HTTPS");
    let pulls = b.link(L, dataflow, events, "Reads events from", "gRPC");
    let streams = b.link(
        L,
        dataflow,
        bigquery,
        "Streams rows into",
        "Storage Write API",
    );
    let archives = b.link(L, dataflow, archive, "Archives raw events in", "Avro");
    b.link(L, composer, bigquery, "Runs the daily models in", "SQL");
    b.link(L, vertex, bigquery, "Trains forecasts on", "SQL");
    let queries = b.link(L, looker, bigquery, "Queries", "SQL");
    let opens = b.link(L, analyst, looker, "Reads dashboards in", "HTTPS");
    b.link(L, tables, bigquery, "Lists the tables of", "");
    b.link(L, analyst, tables, "Finds tables in", "HTTPS");

    b.zone(
        "europe-west4",
        "gcpRegion",
        &[dataflow, bigquery, archive, composer, vertex],
    );
    b.zone(
        "analytics-prod",
        "gcpProject",
        &[
            events, dataflow, bigquery, archive, composer, vertex, looker, tables,
        ],
    );

    let flow = b.flow(
        "Event to dashboard",
        &[
            (apps, (40.0, 40.0)),
            (events, (380.0, 40.0)),
            (dataflow, (720.0, 40.0)),
            (archive, (1060.0, 40.0)),
            (analyst, (40.0, 330.0)),
            (looker, (380.0, 330.0)),
            (bigquery, (720.0, 330.0)),
        ],
    );
    b.step(flow, sends, "Sends an event", r#"{"technology": "HTTPS"}"#);
    b.step(flow, pulls, "Pulls the event", r#"{"technology": "gRPC"}"#);
    b.step(flow, streams, "Streams the row", r#"{}"#);
    b.step(
        flow,
        archives,
        "Archives the event",
        r#"{"technology": "Avro"}"#,
    );
    b.step(
        flow,
        opens,
        "Opens a dashboard",
        r#"{"technology": "HTTPS"}"#,
    );
    b.step(
        flow,
        queries,
        "Runs its queries",
        r#"{"technology": "SQL"}"#,
    );
    b.done()
}

// ---------------------------------------------------------------------------------------------
// An example added to the view that is open (`addExample`, J90): its boxes, connections and
// diagrams join the workspace's, the cards of its Overview come onto the open view to the right
// of the cards there. Opened inside a box, its boxes become that box's parts and the views of its
// Overview views of that box.

/// How far the example's cards stand to the right of the cards on the view.
const APART: f64 = 8.0 * boxes::CARD_GAP;

/// `freeId`: an id like `wanted`, with a number when it is taken; then taken.
fn free_id(wanted: &str, taken: &mut HashSet<String>) -> String {
    let mut id = wanted.to_string();
    let mut n = 2;
    while taken.contains(&id) {
        id = format!("{wanted}{n}");
        n += 1;
    }
    taken.insert(id.clone());
    id
}

/// `freeName`: a name like `wanted`, with a number when another has it: "Page request 2".
fn free_name(wanted: &str, taken: &mut HashSet<String>) -> String {
    let mut name = wanted.to_string();
    let mut n = 2;
    while taken.contains(&name) {
        name = format!("{wanted} {n}");
        n += 1;
    }
    taken.insert(name.clone());
    name
}

/// Where the cards of a view start and end: left, top and right; none without cards.
fn bounds(view: &View) -> Option<(f64, f64, f64)> {
    if view.positions.is_empty() {
        return None;
    }
    let ps = view.positions.iter();
    let left = ps.clone().map(|(_, p)| p.x).fold(f64::INFINITY, f64::min);
    let top = ps.clone().map(|(_, p)| p.y).fold(f64::INFINITY, f64::min);
    let right = ps
        .map(|(id, p)| p.x + boxes::card_size(view, id).width)
        .fold(f64::NEG_INFINITY, f64::max);
    Some((left, top, right))
}

/// The ids an example's things take in the workspace it joins.
struct Renames {
    objects: HashMap<String, String>,
    connections: HashMap<String, String>,
}

impl Renames {
    fn object(&self, id: &str) -> String {
        self.objects.get(id).cloned().unwrap_or_default()
    }

    fn connection(&self, id: &str) -> String {
        self.connections.get(id).cloned().unwrap_or_default()
    }

    fn ids(&self, list: &Option<Vec<String>>) -> Option<Vec<String>> {
        list.as_ref()
            .map(|l| l.iter().map(|id| self.object(id)).collect())
    }

    /// A view of the example with the ids of this workspace, moved by `shift`; its frames take
    /// ids not among `group_ids`, when given.
    fn view(&self, view: &View, shift: Point, group_ids: Option<&mut HashSet<String>>) -> View {
        let mut renamed = view.clone();
        let group_map: HashMap<String, String> = match group_ids {
            Some(taken) => view
                .groups
                .iter()
                .flatten()
                .map(|g| (g.id.clone(), free_id(&g.id, taken)))
                .collect(),
            None => view
                .groups
                .iter()
                .flatten()
                .map(|g| (g.id.clone(), g.id.clone()))
                .collect(),
        };
        renamed.positions = view
            .positions
            .iter()
            .filter_map(|(id, p)| {
                self.objects.get(id).map(|to| {
                    (
                        to.clone(),
                        Point {
                            x: p.x + shift.x,
                            y: p.y + shift.y,
                        },
                    )
                })
            })
            .collect();
        renamed.connections = view
            .connections
            .iter()
            .map(|id| self.connection(id))
            .collect();
        renamed.sizes = view.sizes.as_ref().map(|sizes| {
            sizes
                .iter()
                .filter_map(|(id, size)| self.objects.get(id).map(|to| (to.clone(), *size)))
                .collect()
        });
        renamed.groups = view.groups.as_ref().map(|groups| {
            groups
                .iter()
                .map(|g| ViewGroup {
                    id: group_map[&g.id].clone(),
                    parent: g
                        .parent
                        .as_ref()
                        .map(|p| group_map.get(p).cloned().unwrap_or_default()),
                    members: g.members.iter().map(|id| self.object(id)).collect(),
                    ..g.clone()
                })
                .collect()
        });
        renamed.attached = view.attached.as_ref().map(|attached| {
            attached
                .iter()
                .map(|(note, card)| (self.object(note), self.object(card)))
                .collect::<Record<String>>()
        });
        renamed.deployed = self.ids(&view.deployed);
        renamed.around = self.ids(&view.around);
        renamed.left_off = self.ids(&view.left_off);
        if let Some(flow) = &mut renamed.flow {
            for step in &mut flow.steps {
                step.connection = self.connection(&step.connection);
            }
        }
        renamed
    }
}

/// `addExample`: the workspace with an example added to one of its views, in the example's
/// edition. Unchanged for an example or a view it does not know, on a flow, a System Context
/// view or a drawing of an interaction, and when the result would be no workspace.
pub fn add_example<'a>(
    ws: &'a Workspace,
    view_id: &str,
    example_id: &str,
    edition: Option<f64>,
) -> Applied<Cow<'a, Workspace>> {
    let target = ws.views.iter().find(|v| v.id == view_id);
    let example = example_workspace(example_id, edition)?;
    let (Some(target), Some(example)) = (target, example) else {
        return Ok(Cow::Borrowed(ws));
    };
    if target.flow.is_some() || target.context.is_some() || target.interaction.is_some() {
        return Ok(Cow::Borrowed(ws));
    }
    let scope = target.scope.clone();
    let mut object_ids: HashSet<String> = ws.model.objects.iter().map(|o| o.id.clone()).collect();
    let mut connection_ids: HashSet<String> =
        ws.model.connections.iter().map(|c| c.id.clone()).collect();
    let renames = Renames {
        objects: example
            .model
            .objects
            .iter()
            .map(|o| (o.id.clone(), free_id(&o.id, &mut object_ids)))
            .collect(),
        connections: example
            .model
            .connections
            .iter()
            .map(|c| (c.id.clone(), free_id(&c.id, &mut connection_ids)))
            .collect(),
    };
    let objects: Vec<Shared<ModelObject>> = example
        .model
        .objects
        .iter()
        .map(|o| ModelObject {
            id: renames.object(&o.id),
            parent: match &o.parent {
                None => scope.clone(),
                Some(parent) => Some(renames.object(parent)),
            },
            ..(**o).clone()
        })
        .map(Shared::from)
        .collect();
    let connections: Vec<Shared<Connection>> = example
        .model
        .connections
        .iter()
        .map(|c| Connection {
            id: renames.connection(&c.id),
            from: renames.object(&c.from),
            to: renames.object(&c.to),
            ..(**c).clone()
        })
        .map(Shared::from)
        .collect();

    // The Overview of the example onto the open view, to the right of what is there.
    let overview = example
        .views
        .iter()
        .find(|v| v.id == ROOT_VIEW_ID)
        .expect("an example has its Overview");
    let shift = match (bounds(target), bounds(overview)) {
        (Some((_, here_top, here_right)), Some((there_left, there_top, _))) => Point {
            x: here_right + APART - there_left,
            y: here_top - there_top,
        },
        _ => Point { x: 0.0, y: 0.0 },
    };
    // Frames are found by their names on a view: one of the example's takes a number when the view has its name.
    let mut group_names: HashSet<String> = target
        .groups
        .iter()
        .flatten()
        .map(|g| g.name.clone())
        .collect();
    let mut group_ids: HashSet<String> = target
        .groups
        .iter()
        .flatten()
        .map(|g| g.id.clone())
        .collect();
    let brought = renames.view(overview, shift, Some(&mut group_ids));
    let mut merged = target.clone();
    merged.positions.extend(brought.positions);
    merged.connections.extend(brought.connections);
    if target.sizes.is_some() || brought.sizes.is_some() {
        let mut sizes = target.sizes.clone().unwrap_or_default();
        sizes.extend(brought.sizes.unwrap_or_default());
        merged.sizes = Some(sizes);
    }
    if target.groups.is_some() || brought.groups.is_some() {
        let mut groups = target.groups.clone().unwrap_or_default();
        groups.extend(
            brought
                .groups
                .unwrap_or_default()
                .into_iter()
                .map(|g| ViewGroup {
                    name: free_name(&g.name, &mut group_names),
                    ..g
                }),
        );
        merged.groups = Some(groups);
    }
    if target.attached.is_some() || brought.attached.is_some() {
        let mut attached = target.attached.clone().unwrap_or_default();
        attached.extend(brought.attached.unwrap_or_default());
        merged.attached = Some(attached);
    }

    // Its other views come along: those inside its boxes as they are, those of its Overview as
    // views of the box the open view is inside (the Overview's, when it is inside none).
    let mut next = 0.0_f64;
    for view in &ws.views {
        next = next.max(boxes::numbered(&view.id, "view-")?);
    }
    let mut next = next as u64;
    let view_map: HashMap<&str, String> = example
        .views
        .iter()
        .filter(|v| v.id != ROOT_VIEW_ID)
        .map(|v| {
            next += 1;
            (v.id.as_str(), format!("view-{next}"))
        })
        .collect();
    let mut view_names: HashMap<Option<String>, HashSet<String>> = HashMap::default();
    let mut others: Vec<View> = Vec::new();
    for view in &example.views {
        if view.id == ROOT_VIEW_ID {
            continue;
        }
        // A System Context view is one of the Overview's: inside a box there is none.
        if view.context.is_some() && scope.is_some() {
            continue;
        }
        let mut renamed = renames.view(view, Point { x: 0.0, y: 0.0 }, None);
        let into = match &view.scope {
            None => scope.clone(),
            Some(s) => Some(renames.object(s)),
        };
        renamed.id = view_map[view.id.as_str()].clone();
        renamed.name = view.name.as_ref().map(|name| {
            let taken = view_names.entry(into.clone()).or_insert_with(|| {
                ws.views
                    .iter()
                    .filter(|v| v.scope == into)
                    .filter_map(|v| v.name.clone())
                    .collect()
            });
            free_name(name, taken)
        });
        renamed.scope = into;
        renamed.context = view.context.as_ref().map(|c| renames.object(c));
        others.push(renamed);
    }

    let mut added = ws.clone();
    added.model.objects.extend(objects);
    added.model.connections.extend(connections);
    for view in &mut added.views {
        if view.id == view_id {
            *view = merged.clone();
        }
    }
    added.views.extend(others.into_iter().map(Shared::from));
    if let Cow::Owned(synced) = boxes::sync_view(&added, view_id)? {
        added = synced;
    }
    if let Cow::Owned(synced) = boxes::sync_view(&added, ROOT_VIEW_ID)? {
        added = synced;
    }
    if !loaded::is_valid(&added) {
        return Ok(Cow::Borrowed(ws));
    }
    Ok(Cow::Owned(added))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_ids_are_those_of_the_catalogue() {
        assert!(
            EXAMPLES
                .iter()
                .map(|e| e.id)
                .eq(EXAMPLE_IDS.iter().copied())
        );
    }

    #[test]
    fn builds_every_example_of_the_catalogue() {
        for example in EXAMPLES {
            let ws = example_workspace(example.id, None).unwrap().unwrap();
            assert!(loaded::is_valid(&ws), "{} is no workspace", example.id);
            assert!(ws.model.objects.len() > 5, "{} is nearly empty", example.id);
        }
        let first = example_workspace("bookshop", Some(1.0)).unwrap().unwrap();
        let second = example_workspace("bookshop", Some(2.0)).unwrap().unwrap();
        assert!(first.views.len() < second.views.len());
        assert_eq!(example_workspace("nope", None).unwrap(), None);
    }
}
