// XMI files as other tools write them, made up for the tests of the import (#37): no file of OMG or
// of a tool is copied (docs/agents/licences.md). Each has what its tool's files are known for.

/**
 * Enterprise Architect, XMI 2.1: OMG's namespaces of 2.1, one package of the model around all, types
 * of EA's own (`EAJava_String`), references as children (`xmi:idref`), a comment's body as an
 * attribute, an association's ends destination first, an unlimited bound as -1, a stereotype of
 * EA's profile, and EA's own diagrams with their geometry in its extension: one of them a timing
 * diagram, and an information flow, which Drillgram does not read.
 */
export const EA_XMI = `<?xml version="1.0" encoding="windows-1252"?>
<xmi:XMI xmi:version="2.1" xmlns:uml="http://schema.omg.org/spec/UML/2.1" xmlns:xmi="http://schema.omg.org/spec/XMI/2.1" xmlns:thecustomprofile="http://www.sparxsystems.com/profiles/thecustomprofile/1.0">
  <xmi:Documentation exporter="Enterprise Architect" exporterVersion="6.5"/>
  <uml:Model xmi:type="uml:Model" name="EA_Model" visibility="public">
    <packagedElement xmi:type="uml:Package" xmi:id="EAPK_SHOP" name="Shop" visibility="public">
      <packagedElement xmi:type="uml:Class" xmi:id="EAID_CUSTOMER" name="Customer" visibility="public">
        <ownedComment xmi:type="uml:Comment" xmi:id="EAID_NOTE" body="Buys things">
          <annotatedElement xmi:idref="EAID_CUSTOMER"/>
        </ownedComment>
        <generalization xmi:type="uml:Generalization" xmi:id="EAID_GENERAL" general="EAID_PARTY"/>
        <ownedAttribute xmi:type="uml:Property" xmi:id="EAID_EMAIL" name="email" visibility="private" isStatic="false" isReadOnly="false" isDerived="false" isOrdered="false" isUnique="true" isDerivedUnion="false">
          <lowerValue xmi:type="uml:LiteralInteger" xmi:id="EAID_EMAIL_LOWER" value="1"/>
          <upperValue xmi:type="uml:LiteralInteger" xmi:id="EAID_EMAIL_UPPER" value="1"/>
          <type xmi:idref="EAJava_String"/>
        </ownedAttribute>
      </packagedElement>
      <packagedElement xmi:type="uml:Class" xmi:id="EAID_ORDER" name="Order" visibility="public" isAbstract="false">
        <ownedOperation xmi:id="EAID_PLACE" name="place" visibility="public" concurrency="sequential">
          <ownedParameter xmi:id="EAID_PLACE_RETURN" name="return" direction="return" type="EAJava_boolean"/>
          <ownedParameter xmi:id="EAID_PLACE_TOTAL" name="total" direction="in" type="EAJava_int"/>
        </ownedOperation>
      </packagedElement>
      <packagedElement xmi:type="uml:Class" xmi:id="EAID_PARTY" name="Party" visibility="public" isAbstract="true"/>
      <packagedElement xmi:type="uml:Association" xmi:id="EAID_PLACES" name="places" visibility="public">
        <memberEnd xmi:idref="EAID_dst_PLACES"/>
        <memberEnd xmi:idref="EAID_src_PLACES"/>
        <ownedEnd xmi:type="uml:Property" xmi:id="EAID_src_PLACES" visibility="public" association="EAID_PLACES" isStatic="false" aggregation="none">
          <type xmi:idref="EAID_CUSTOMER"/>
          <lowerValue xmi:type="uml:LiteralInteger" xmi:id="EAID_src_LOWER" value="1"/>
          <upperValue xmi:type="uml:LiteralInteger" xmi:id="EAID_src_UPPER" value="1"/>
        </ownedEnd>
        <ownedEnd xmi:type="uml:Property" xmi:id="EAID_dst_PLACES" name="orders" visibility="public" association="EAID_PLACES" isStatic="false" aggregation="none">
          <type xmi:idref="EAID_ORDER"/>
          <lowerValue xmi:type="uml:LiteralInteger" xmi:id="EAID_dst_LOWER" value="0"/>
          <upperValue xmi:type="uml:LiteralUnlimitedNatural" xmi:id="EAID_dst_UPPER" value="-1"/>
        </ownedEnd>
      </packagedElement>
      <packagedElement xmi:type="uml:InformationFlow" xmi:id="EAID_FLOW" name="pays" visibility="public" informationSource="EAID_CUSTOMER" informationTarget="EAID_ORDER"/>
      <packagedElement xmi:type="uml:Actor" xmi:id="EAID_CLERK" name="Clerk" visibility="public"/>
      <packagedElement xmi:type="uml:UseCase" xmi:id="EAID_PAY" name="Pay" visibility="public">
        <include xmi:type="uml:Include" xmi:id="EAID_INCLUDE" addition="EAID_LOGIN"/>
      </packagedElement>
      <packagedElement xmi:type="uml:UseCase" xmi:id="EAID_LOGIN" name="Log in" visibility="public"/>
    </packagedElement>
  </uml:Model>
  <thecustomprofile:entity base_Class="EAID_CUSTOMER"/>
  <xmi:Extension extender="Enterprise Architect" extenderID="6.5">
    <elements>
      <element xmi:idref="EAID_CUSTOMER" xmi:type="uml:Class" name="Customer" scope="public"/>
    </elements>
    <diagrams>
      <diagram xmi:id="EAID_DIAGRAM_SHOP">
        <model package="EAPK_SHOP" localID="1" owner="EAPK_SHOP"/>
        <properties name="Shop" type="Logical"/>
        <elements>
          <element geometry="Left=100;Top=80;Right=210;Bottom=150;" subject="EAID_CUSTOMER" seqno="1" style=""/>
          <element geometry="Left=360;Top=80;Right=470;Bottom=150;" subject="EAID_ORDER" seqno="2" style=""/>
          <element geometry="Left=100;Top=260;Right=210;Bottom=330;" subject="EAID_PARTY" seqno="3" style=""/>
        </elements>
      </diagram>
      <diagram xmi:id="EAID_DIAGRAM_TIMING">
        <model package="EAPK_SHOP" localID="2" owner="EAPK_SHOP"/>
        <properties name="Order timing" type="Timing"/>
        <elements/>
      </diagram>
    </diagrams>
  </xmi:Extension>
</xmi:XMI>
`

/**
 * Papyrus, Eclipse UML2 5.0 (XMI 2.5): the model is the root, without xmi:XMI around it; primitive
 * types from Eclipse's library by `pathmap:`; a state machine with a guard it owns, an effect, a
 * trigger of a signal event, an initial pseudostate of no said kind, a composite state with a named
 * region, a junction; a class with a constraint in OCL; an id with a hyphen.
 */
export const PAPYRUS_XMI = `<?xml version="1.0" encoding="UTF-8"?>
<uml:Model xmi:version="20131001" xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.eclipse.org/uml2/5.0.0/UML" xmi:id="_model" name="Lamp">
  <packageImport xmi:type="uml:PackageImport" xmi:id="_import">
    <importedPackage xmi:type="uml:Model" href="pathmap://UML_LIBRARIES/UMLPrimitiveTypes.library.uml#_0"/>
  </packageImport>
  <packagedElement xmi:type="uml:Class" xmi:id="_lamp" name="Lamp">
    <ownedRule xmi:type="uml:Constraint" xmi:id="_positive" name="positive" constrainedElement="_lamp">
      <specification xmi:type="uml:OpaqueExpression" xmi:id="_positive_spec">
        <language>OCL</language>
        <body>watts &gt; 0</body>
      </specification>
    </ownedRule>
    <ownedAttribute xmi:type="uml:Property" xmi:id="_watts" name="watts">
      <type xmi:type="uml:PrimitiveType" href="pathmap://UML_LIBRARIES/UMLPrimitiveTypes.library.uml#Integer"/>
    </ownedAttribute>
  </packagedElement>
  <packagedElement xmi:type="uml:StateMachine" xmi:id="_machine" name="LampMachine">
    <region xmi:type="uml:Region" xmi:id="_region" name="Region1">
      <transition xmi:type="uml:Transition" xmi:id="_start" source="_initial" target="_off"/>
      <transition xmi:type="uml:Transition" xmi:id="_switch" source="_off" target="_on-1" guard="_powered">
        <ownedRule xmi:type="uml:Constraint" xmi:id="_powered">
          <specification xmi:type="uml:OpaqueExpression" xmi:id="_powered_spec">
            <body>powered</body>
          </specification>
        </ownedRule>
        <effect xmi:type="uml:OpaqueBehavior" xmi:id="_light">
          <body>light()</body>
        </effect>
        <trigger xmi:type="uml:Trigger" xmi:id="_trigger" event="_switchOn"/>
      </transition>
      <subvertex xmi:type="uml:Pseudostate" xmi:id="_initial" name="Initial"/>
      <subvertex xmi:type="uml:State" xmi:id="_off" name="Off"/>
      <subvertex xmi:type="uml:State" xmi:id="_on-1" name="On">
        <region xmi:type="uml:Region" xmi:id="_inner" name="Inner">
          <subvertex xmi:type="uml:State" xmi:id="_bright" name="Bright"/>
        </region>
      </subvertex>
      <subvertex xmi:type="uml:Pseudostate" xmi:id="_junction" name="J" kind="junction"/>
    </region>
  </packagedElement>
  <packagedElement xmi:type="uml:SignalEvent" xmi:id="_switchOn" name="switchOn"/>
</uml:Model>
`

/**
 * MagicDraw / Cameo, XMI 2.5.1 with UMLDI: a component with a port and a part and a connector whose
 * kind is written, an activity with an action of another metaclass, a pin, a flow guarded by a
 * literal and a partition, an interaction with a combined fragment, a class diagram's shapes, and an
 * interaction diagram of the kind timing.
 */
export const CAMEO_XMI = `<?xml version="1.0" encoding="UTF-8"?>
<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20131001" xmlns:umldi="http://www.omg.org/spec/UML/20131001/UMLDI" xmlns:dc="http://www.omg.org/spec/DD/20131001/DC">
  <xmi:Documentation>
    <xmi:exporter>MagicDraw Clean XMI Exporter</xmi:exporter>
    <xmi:exporterVersion>2021x</xmi:exporterVersion>
  </xmi:Documentation>
  <uml:Model xmi:type="uml:Model" xmi:id="_model" name="Orders">
    <packagedElement xmi:type="uml:Component" xmi:id="_orders" name="Orders">
      <ownedAttribute xmi:type="uml:Port" xmi:id="_web" name="web" type="_api"/>
      <ownedAttribute xmi:type="uml:Property" xmi:id="_engine" name="engine" aggregation="composite" type="_engineType">
        <upperValue xmi:type="uml:LiteralUnlimitedNatural" xmi:id="_engine_upper" value="2"/>
        <lowerValue xmi:type="uml:LiteralInteger" xmi:id="_engine_lower" value="2"/>
      </ownedAttribute>
      <ownedConnector xmi:type="uml:Connector" xmi:id="_delegates" name="delegates" kind="delegation">
        <end xmi:type="uml:ConnectorEnd" xmi:id="_delegates_web" role="_web"/>
        <end xmi:type="uml:ConnectorEnd" xmi:id="_delegates_engine" role="_engine"/>
      </ownedConnector>
    </packagedElement>
    <packagedElement xmi:type="uml:Interface" xmi:id="_api" name="OrdersApi"/>
    <packagedElement xmi:type="uml:Class" xmi:id="_engineType" name="Engine"/>
    <packagedElement xmi:type="uml:Activity" xmi:id="_ship" name="Ship">
      <node xmi:type="uml:InitialNode" xmi:id="_begin"/>
      <node xmi:type="uml:CallOperationAction" xmi:id="_pack" name="Pack">
        <argument xmi:type="uml:InputPin" xmi:id="_pack_in" name="parcel"/>
      </node>
      <node xmi:type="uml:ActivityFinalNode" xmi:id="_end"/>
      <edge xmi:type="uml:ControlFlow" xmi:id="_flow1" source="_begin" target="_pack"/>
      <edge xmi:type="uml:ControlFlow" xmi:id="_flow2" source="_pack" target="_end">
        <guard xmi:type="uml:LiteralString" xmi:id="_flow2_guard" value="done"/>
      </edge>
      <group xmi:type="uml:ActivityPartition" xmi:id="_store" name="Store" node="_pack"/>
    </packagedElement>
    <packagedElement xmi:type="uml:Interaction" xmi:id="_paying" name="Paying">
      <ownedAttribute xmi:type="uml:Property" xmi:id="_shopPart" name="shop" type="_orders"/>
      <ownedAttribute xmi:type="uml:Property" xmi:id="_bankPart" name="bank"/>
      <lifeline xmi:type="uml:Lifeline" xmi:id="_shop" name="shop" represents="_shopPart"/>
      <lifeline xmi:type="uml:Lifeline" xmi:id="_bank" name="bank" represents="_bankPart"/>
      <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_paySend" covered="_bank" message="_pay"/>
      <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_payReceive" covered="_shop" message="_pay"/>
      <fragment xmi:type="uml:CombinedFragment" xmi:id="_paid" interactionOperator="opt" covered="_shop _bank">
        <operand xmi:type="uml:InteractionOperand" xmi:id="_paidOperand">
          <guard xmi:type="uml:InteractionConstraint" xmi:id="_paidGuard">
            <specification xmi:type="uml:LiteralString" xmi:id="_paidGuardSpec" value="paid"/>
          </guard>
          <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_okSend" covered="_shop" message="_ok"/>
          <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_okReceive" covered="_bank" message="_ok"/>
        </operand>
      </fragment>
      <message xmi:type="uml:Message" xmi:id="_pay" name="pay" messageSort="synchCall" sendEvent="_paySend" receiveEvent="_payReceive"/>
      <message xmi:type="uml:Message" xmi:id="_ok" name="ok" messageSort="reply" sendEvent="_okSend" receiveEvent="_okReceive"/>
    </packagedElement>
  </uml:Model>
  <umldi:UMLClassDiagram xmi:id="_structure" name="Structure" modelElement="_model">
    <ownedElement xmi:type="umldi:UMLShape" xmi:id="_ordersShape" modelElement="_orders">
      <bounds xmi:type="dc:Bounds" x="40" y="60" width="300" height="200"/>
    </ownedElement>
    <ownedElement xmi:type="umldi:UMLShape" xmi:id="_apiShape" modelElement="_api">
      <bounds xmi:type="dc:Bounds" x="420" y="60" width="160" height="80"/>
    </ownedElement>
  </umldi:UMLClassDiagram>
  <umldi:UMLInteractionDiagram xmi:id="_timing" name="Timing" kind="timing" modelElement="_paying"/>
</xmi:XMI>
`

/**
 * Papyrus, Eclipse UML2 5.0 (XMI 2.5), a timing diagram (UML 2.5.1, 17.12): the model is the root;
 * one interaction whose lifelines have state invariants (UML 17.12.25), each its invariant a
 * constraint whose specification says the state (an opaque expression, or a literal string);
 * messages between occurrences; a time constraint (8.4, 17.7) that fixes when the first message is
 * sent, its interval of one time expression (packaged in the model, as Papyrus keeps them); a
 * duration constraint from one state invariant to another, its interval of two durations; a time
 * constraint on the reply's receipt, its text an opaque expression; a time observation. No layout
 * (Papyrus keeps it in a file of its own): the state invariants say it is a timing diagram.
 */
export const PAPYRUS_TIMING_XMI = `<?xml version="1.0" encoding="UTF-8"?>
<uml:Model xmi:version="20131001" xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.eclipse.org/uml2/5.0.0/UML" xmi:id="_model" name="Shop">
  <packagedElement xmi:type="uml:Interaction" xmi:id="_ordering" name="Ordering">
    <ownedRule xmi:type="uml:TimeConstraint" xmi:id="_idleAt" constrainedElement="_idle">
      <specification xmi:type="uml:TimeInterval" xmi:id="_idleAtInterval" min="_zero" max="_zero"/>
    </ownedRule>
    <ownedRule xmi:type="uml:TimeConstraint" xmi:id="_orderAt" constrainedElement="_orderSend">
      <specification xmi:type="uml:TimeInterval" xmi:id="_orderAtInterval" min="_three" max="_three"/>
    </ownedRule>
    <ownedRule xmi:type="uml:DurationConstraint" xmi:id="_window" constrainedElement="_idle _waiting">
      <specification xmi:type="uml:DurationInterval" xmi:id="_windowInterval" min="_windowMin" max="_windowMax"/>
    </ownedRule>
    <ownedRule xmi:type="uml:TimeConstraint" xmi:id="_deadline" constrainedElement="_okReceive">
      <specification xmi:type="uml:TimeInterval" xmi:id="_deadlineInterval" min="_deadlineTime" max="_deadlineTime"/>
    </ownedRule>
    <lifeline xmi:type="uml:Lifeline" xmi:id="_customer" name="Customer" coveredBy="_idle _orderSend _waiting _okReceive"/>
    <lifeline xmi:type="uml:Lifeline" xmi:id="_shop" name="Shop" coveredBy="_closed _orderReceive _open _okSend"/>
    <fragment xmi:type="uml:StateInvariant" xmi:id="_idle" covered="_customer">
      <invariant xmi:type="uml:Constraint" xmi:id="_idleInvariant" constrainedElement="_customer">
        <specification xmi:type="uml:OpaqueExpression" xmi:id="_idleSpec">
          <body>Idle</body>
        </specification>
      </invariant>
    </fragment>
    <fragment xmi:type="uml:StateInvariant" xmi:id="_closed" covered="_shop">
      <invariant xmi:type="uml:Constraint" xmi:id="_closedInvariant" constrainedElement="_shop">
        <specification xmi:type="uml:LiteralString" xmi:id="_closedSpec" value="Closed"/>
      </invariant>
    </fragment>
    <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_orderSend" covered="_customer" message="_order"/>
    <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_orderReceive" covered="_shop" message="_order"/>
    <fragment xmi:type="uml:StateInvariant" xmi:id="_waiting" covered="_customer">
      <invariant xmi:type="uml:Constraint" xmi:id="_waitingInvariant" constrainedElement="_customer">
        <specification xmi:type="uml:OpaqueExpression" xmi:id="_waitingSpec">
          <body>Waiting</body>
        </specification>
      </invariant>
    </fragment>
    <fragment xmi:type="uml:StateInvariant" xmi:id="_open" covered="_shop">
      <invariant xmi:type="uml:Constraint" xmi:id="_openInvariant" constrainedElement="_shop">
        <specification xmi:type="uml:LiteralString" xmi:id="_openSpec" value="Open"/>
      </invariant>
    </fragment>
    <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_okSend" covered="_shop" message="_ok"/>
    <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_okReceive" covered="_customer" message="_ok"/>
    <message xmi:type="uml:Message" xmi:id="_order" name="order()" messageSort="asynchCall" receiveEvent="_orderReceive" sendEvent="_orderSend"/>
    <message xmi:type="uml:Message" xmi:id="_ok" name="ok" messageSort="reply" receiveEvent="_okReceive" sendEvent="_okSend"/>
  </packagedElement>
  <packagedElement xmi:type="uml:TimeExpression" xmi:id="_zero" name="zero">
    <expr xmi:type="uml:LiteralInteger" xmi:id="_zeroValue"/>
  </packagedElement>
  <packagedElement xmi:type="uml:TimeExpression" xmi:id="_three" name="three">
    <expr xmi:type="uml:LiteralInteger" xmi:id="_threeValue" value="3"/>
  </packagedElement>
  <packagedElement xmi:type="uml:Duration" xmi:id="_windowMin" name="windowMin">
    <expr xmi:type="uml:LiteralString" xmi:id="_windowMinValue" value="t"/>
  </packagedElement>
  <packagedElement xmi:type="uml:Duration" xmi:id="_windowMax" name="windowMax">
    <expr xmi:type="uml:LiteralString" xmi:id="_windowMaxValue" value="t+3"/>
  </packagedElement>
  <packagedElement xmi:type="uml:TimeExpression" xmi:id="_deadlineTime" name="deadline">
    <expr xmi:type="uml:OpaqueExpression" xmi:id="_deadlineValue">
      <body>t &lt;= 5</body>
    </expr>
  </packagedElement>
  <packagedElement xmi:type="uml:TimeObservation" xmi:id="_t" name="t" event="_orderSend"/>
</uml:Model>
`

/**
 * MagicDraw / Cameo, XMI 2.5.1 with UMLDI, an interaction overview (UML 2.5.1, 17.10): an activity
 * whose nodes are call behavior actions of interactions. One calls an interaction packaged beside
 * the activity (an interaction use, "ref"), the other one the activity owns itself
 * (`ownedBehavior`: an inline interaction, "sd"); each interaction whole, with its lifelines and
 * messages; control flows, one guarded; a diagram of the kind `overview` (UMLDI's
 * `UMLInteractionDiagramKind`) whose shapes place the nodes.
 */
export const CAMEO_OVERVIEW_XMI = `<?xml version="1.0" encoding="UTF-8"?>
<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20131001" xmlns:umldi="http://www.omg.org/spec/UML/20131001/UMLDI" xmlns:dc="http://www.omg.org/spec/DD/20131001/DC">
  <xmi:Documentation>
    <xmi:exporter>MagicDraw Clean XMI Exporter</xmi:exporter>
    <xmi:exporterVersion>2021x</xmi:exporterVersion>
  </xmi:Documentation>
  <uml:Model xmi:type="uml:Model" xmi:id="_model" name="Orders">
    <packagedElement xmi:type="uml:Activity" xmi:id="_process" name="Order process">
      <ownedBehavior xmi:type="uml:Interaction" xmi:id="_refunding" name="Refund">
        <ownedAttribute xmi:type="uml:Property" xmi:id="_refundShopPart" name="shop"/>
        <ownedAttribute xmi:type="uml:Property" xmi:id="_refundCustomerPart" name="customer"/>
        <lifeline xmi:type="uml:Lifeline" xmi:id="_refundShop" name="Shop" represents="_refundShopPart"/>
        <lifeline xmi:type="uml:Lifeline" xmi:id="_refundCustomer" name="Customer" represents="_refundCustomerPart"/>
        <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_refundSend" covered="_refundShop" message="_refundMessage"/>
        <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_refundReceive" covered="_refundCustomer" message="_refundMessage"/>
        <message xmi:type="uml:Message" xmi:id="_refundMessage" name="refund()" messageSort="asynchCall" sendEvent="_refundSend" receiveEvent="_refundReceive"/>
      </ownedBehavior>
      <node xmi:type="uml:InitialNode" xmi:id="_start" name="Start"/>
      <node xmi:type="uml:CallBehaviorAction" xmi:id="_checkout" name="Checkout" behavior="_checkingOut"/>
      <node xmi:type="uml:CallBehaviorAction" xmi:id="_refund" name="Refund" behavior="_refunding"/>
      <node xmi:type="uml:ActivityFinalNode" xmi:id="_done" name="Done"/>
      <edge xmi:type="uml:ControlFlow" xmi:id="_flow1" source="_start" target="_checkout"/>
      <edge xmi:type="uml:ControlFlow" xmi:id="_flow2" source="_checkout" target="_refund">
        <guard xmi:type="uml:LiteralString" xmi:id="_flow2Guard" value="returned"/>
      </edge>
      <edge xmi:type="uml:ControlFlow" xmi:id="_flow3" source="_refund" target="_done"/>
    </packagedElement>
    <packagedElement xmi:type="uml:Interaction" xmi:id="_checkingOut" name="Checkout">
      <ownedAttribute xmi:type="uml:Property" xmi:id="_cartPart" name="cart"/>
      <ownedAttribute xmi:type="uml:Property" xmi:id="_paymentsPart" name="payments"/>
      <lifeline xmi:type="uml:Lifeline" xmi:id="_cart" name="Cart" represents="_cartPart"/>
      <lifeline xmi:type="uml:Lifeline" xmi:id="_payments" name="Payments" represents="_paymentsPart"/>
      <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_paySend" covered="_cart" message="_pay"/>
      <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_payReceive" covered="_payments" message="_pay"/>
      <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_paidSend" covered="_payments" message="_paid"/>
      <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_paidReceive" covered="_cart" message="_paid"/>
      <message xmi:type="uml:Message" xmi:id="_pay" name="pay()" messageSort="synchCall" sendEvent="_paySend" receiveEvent="_payReceive"/>
      <message xmi:type="uml:Message" xmi:id="_paid" name="paid" messageSort="reply" sendEvent="_paidSend" receiveEvent="_paidReceive"/>
    </packagedElement>
  </uml:Model>
  <umldi:UMLInteractionDiagram xmi:id="_overview" name="Order process" kind="overview" modelElement="_process">
    <ownedElement xmi:type="umldi:UMLShape" xmi:id="_startShape" modelElement="_start">
      <bounds xmi:type="dc:Bounds" x="40" y="40" width="30" height="30"/>
    </ownedElement>
    <ownedElement xmi:type="umldi:UMLShape" xmi:id="_checkoutShape" modelElement="_checkout">
      <bounds xmi:type="dc:Bounds" x="40" y="160" width="200" height="100"/>
    </ownedElement>
    <ownedElement xmi:type="umldi:UMLShape" xmi:id="_refundShape" modelElement="_refund">
      <bounds xmi:type="dc:Bounds" x="40" y="360" width="200" height="120"/>
    </ownedElement>
    <ownedElement xmi:type="umldi:UMLShape" xmi:id="_doneShape" modelElement="_done">
      <bounds xmi:type="dc:Bounds" x="40" y="560" width="30" height="30"/>
    </ownedElement>
  </umldi:UMLInteractionDiagram>
</xmi:XMI>
`

/**
 * MagicDraw / Cameo, XMI 2.5.1 with UMLDI, a composite structure (UML 2.5.1, 11.2 to 11.8): a class
 * "Car" with three parts, two of one type, whose ports are their types' (a port is a feature of its
 * classifier, 11.8.14). Its connectors join ports of parts: each end names the port as its `role`
 * and the part it is reached through as `partWithPort` (11.8.10), one end a port of the car itself.
 * A diagram of the kind composite structure shows the car, its parts and their ports, the ports'
 * shapes nested in their parts' (a port is shown on the border of the part it is reached through).
 */
export const CAMEO_PARTS_XMI = `<?xml version="1.0" encoding="UTF-8"?>
<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20131001" xmlns:umldi="http://www.omg.org/spec/UML/20131001/UMLDI" xmlns:dc="http://www.omg.org/spec/DD/20131001/DC">
  <xmi:Documentation>
    <xmi:exporter>MagicDraw Clean XMI Exporter</xmi:exporter>
    <xmi:exporterVersion>2021x</xmi:exporterVersion>
  </xmi:Documentation>
  <uml:Model xmi:type="uml:Model" xmi:id="_model" name="Vehicles">
    <packagedElement xmi:type="uml:Class" xmi:id="_car" name="Car">
      <ownedAttribute xmi:type="uml:Port" xmi:id="_pedal" name="pedal" aggregation="composite"/>
      <ownedAttribute xmi:type="uml:Property" xmi:id="_engine" name="engine" aggregation="composite" type="_engineType"/>
      <ownedAttribute xmi:type="uml:Property" xmi:id="_front" name="front" aggregation="composite" type="_wheel"/>
      <ownedAttribute xmi:type="uml:Property" xmi:id="_rear" name="rear" aggregation="composite" type="_wheel"/>
      <ownedConnector xmi:type="uml:Connector" xmi:id="_throttle" name="throttle">
        <end xmi:type="uml:ConnectorEnd" xmi:id="_throttle_pedal" role="_pedal"/>
        <end xmi:type="uml:ConnectorEnd" xmi:id="_throttle_engine" role="_intake" partWithPort="_engine"/>
      </ownedConnector>
      <ownedConnector xmi:type="uml:Connector" xmi:id="_driveFront" name="drives">
        <end xmi:type="uml:ConnectorEnd" xmi:id="_driveFront_engine" role="_axle" partWithPort="_engine"/>
        <end xmi:type="uml:ConnectorEnd" xmi:id="_driveFront_wheel" role="_hub" partWithPort="_front"/>
      </ownedConnector>
      <ownedConnector xmi:type="uml:Connector" xmi:id="_driveRear" name="drives">
        <end xmi:type="uml:ConnectorEnd" xmi:id="_driveRear_engine" role="_axle" partWithPort="_engine"/>
        <end xmi:type="uml:ConnectorEnd" xmi:id="_driveRear_wheel" role="_hub" partWithPort="_rear"/>
      </ownedConnector>
    </packagedElement>
    <packagedElement xmi:type="uml:Class" xmi:id="_engineType" name="Engine">
      <ownedAttribute xmi:type="uml:Port" xmi:id="_intake" name="intake" aggregation="composite"/>
      <ownedAttribute xmi:type="uml:Port" xmi:id="_axle" name="axle" aggregation="composite" type="_torque"/>
    </packagedElement>
    <packagedElement xmi:type="uml:Class" xmi:id="_wheel" name="Wheel">
      <ownedAttribute xmi:type="uml:Port" xmi:id="_hub" name="hub" aggregation="composite" type="_torque"/>
    </packagedElement>
    <packagedElement xmi:type="uml:Interface" xmi:id="_torque" name="Torque"/>
  </uml:Model>
  <umldi:UMLCompositeStructureDiagram xmi:id="_structure" name="Car" modelElement="_car">
    <ownedElement xmi:type="umldi:UMLShape" xmi:id="_carShape" modelElement="_car">
      <bounds xmi:type="dc:Bounds" x="20" y="20" width="760" height="420"/>
      <ownedElement xmi:type="umldi:UMLShape" xmi:id="_pedalShape" modelElement="_pedal">
        <bounds xmi:type="dc:Bounds" x="10" y="200" width="20" height="20"/>
      </ownedElement>
      <ownedElement xmi:type="umldi:UMLShape" xmi:id="_engineShape" modelElement="_engine">
        <bounds xmi:type="dc:Bounds" x="80" y="160" width="200" height="100"/>
        <ownedElement xmi:type="umldi:UMLShape" xmi:id="_engineIntakeShape" modelElement="_intake">
          <bounds xmi:type="dc:Bounds" x="70" y="200" width="20" height="20"/>
        </ownedElement>
        <ownedElement xmi:type="umldi:UMLShape" xmi:id="_engineAxleShape" modelElement="_axle">
          <bounds xmi:type="dc:Bounds" x="270" y="200" width="20" height="20"/>
        </ownedElement>
      </ownedElement>
      <ownedElement xmi:type="umldi:UMLShape" xmi:id="_frontShape" modelElement="_front">
        <bounds xmi:type="dc:Bounds" x="460" y="60" width="200" height="100"/>
        <ownedElement xmi:type="umldi:UMLShape" xmi:id="_frontHubShape" modelElement="_hub">
          <bounds xmi:type="dc:Bounds" x="450" y="100" width="20" height="20"/>
        </ownedElement>
      </ownedElement>
      <ownedElement xmi:type="umldi:UMLShape" xmi:id="_rearShape" modelElement="_rear">
        <bounds xmi:type="dc:Bounds" x="460" y="280" width="200" height="100"/>
        <ownedElement xmi:type="umldi:UMLShape" xmi:id="_rearHubShape" modelElement="_hub">
          <bounds xmi:type="dc:Bounds" x="450" y="320" width="20" height="20"/>
        </ownedElement>
      </ownedElement>
    </ownedElement>
  </umldi:UMLCompositeStructureDiagram>
</xmi:XMI>
`

/**
 * MagicDraw / Cameo, XMI 2.5.1, a plain sequence diagram that refers to another (UML 2.5.1,
 * 17.7): two interactions of the file, "Pay" written first; "Checkout" covers its lifelines with an
 * interaction use whose `refersTo` is "Pay" (17.7.6), between two messages. No layout.
 */
export const CAMEO_REF_XMI = `<?xml version="1.0" encoding="UTF-8"?>
<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20131001">
  <xmi:Documentation>
    <xmi:exporter>MagicDraw Clean XMI Exporter</xmi:exporter>
    <xmi:exporterVersion>2021x</xmi:exporterVersion>
  </xmi:Documentation>
  <uml:Model xmi:type="uml:Model" xmi:id="_model" name="Shop">
    <packagedElement xmi:type="uml:Interaction" xmi:id="_paying" name="Pay">
      <ownedAttribute xmi:type="uml:Property" xmi:id="_payCartPart" name="cart"/>
      <ownedAttribute xmi:type="uml:Property" xmi:id="_payBankPart" name="bank"/>
      <lifeline xmi:type="uml:Lifeline" xmi:id="_payCart" name="Cart" represents="_payCartPart"/>
      <lifeline xmi:type="uml:Lifeline" xmi:id="_payBank" name="Bank" represents="_payBankPart"/>
      <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_chargeSend" covered="_payCart" message="_charge"/>
      <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_chargeReceive" covered="_payBank" message="_charge"/>
      <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_chargedSend" covered="_payBank" message="_charged"/>
      <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_chargedReceive" covered="_payCart" message="_charged"/>
      <message xmi:type="uml:Message" xmi:id="_charge" name="charge()" messageSort="synchCall" sendEvent="_chargeSend" receiveEvent="_chargeReceive"/>
      <message xmi:type="uml:Message" xmi:id="_charged" name="charged" messageSort="reply" sendEvent="_chargedSend" receiveEvent="_chargedReceive"/>
    </packagedElement>
    <packagedElement xmi:type="uml:Interaction" xmi:id="_checkingOut" name="Checkout">
      <ownedAttribute xmi:type="uml:Property" xmi:id="_customerPart" name="customer"/>
      <ownedAttribute xmi:type="uml:Property" xmi:id="_cartPart" name="cart"/>
      <lifeline xmi:type="uml:Lifeline" xmi:id="_customer" name="Customer" represents="_customerPart"/>
      <lifeline xmi:type="uml:Lifeline" xmi:id="_cart" name="Cart" represents="_cartPart"/>
      <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_buySend" covered="_customer" message="_buy"/>
      <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_buyReceive" covered="_cart" message="_buy"/>
      <fragment xmi:type="uml:InteractionUse" xmi:id="_payUse" covered="_cart" refersTo="_paying"/>
      <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_doneSend" covered="_cart" message="_done"/>
      <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_doneReceive" covered="_customer" message="_done"/>
      <message xmi:type="uml:Message" xmi:id="_buy" name="buy()" messageSort="synchCall" sendEvent="_buySend" receiveEvent="_buyReceive"/>
      <message xmi:type="uml:Message" xmi:id="_done" name="done" messageSort="reply" sendEvent="_doneSend" receiveEvent="_doneReceive"/>
    </packagedElement>
  </uml:Model>
</xmi:XMI>
`

/**
 * MagicDraw / Cameo, XMI 2.5.1, a sequence diagram whose ref binds messages through gates (UML
 * 2.5.1, 17.4.3.3, #45): "Checkout"'s shop sends pay(30) into the interaction use's actual gate
 * "pay" and gets "paid" out of its actual gate "paid"; "Pay", which it refers to, has the formal
 * gates of those names, through which its bank gets pay(amount) and answers. The formal gate
 * "audit" of "Pay" binds to nothing: no use has an actual gate of that name. No layout.
 */
export const CAMEO_GATE_XMI = `<?xml version="1.0" encoding="UTF-8"?>
<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20131001">
  <xmi:Documentation>
    <xmi:exporter>MagicDraw Clean XMI Exporter</xmi:exporter>
    <xmi:exporterVersion>2021x</xmi:exporterVersion>
  </xmi:Documentation>
  <uml:Model xmi:type="uml:Model" xmi:id="_model" name="Shop">
    <packagedElement xmi:type="uml:Interaction" xmi:id="_paying" name="Pay">
      <ownedAttribute xmi:type="uml:Property" xmi:id="_bankPart" name="bank"/>
      <formalGate xmi:type="uml:Gate" xmi:id="_payIn" name="pay" message="_payInside"/>
      <formalGate xmi:type="uml:Gate" xmi:id="_paidOut" name="paid" message="_paidInside"/>
      <formalGate xmi:type="uml:Gate" xmi:id="_auditOut" name="audit" message="_audit"/>
      <lifeline xmi:type="uml:Lifeline" xmi:id="_bank" name="Bank" represents="_bankPart"/>
      <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_payInsideReceive" covered="_bank" message="_payInside"/>
      <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_auditSend" covered="_bank" message="_audit"/>
      <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_paidInsideSend" covered="_bank" message="_paidInside"/>
      <message xmi:type="uml:Message" xmi:id="_payInside" name="pay(amount)" messageSort="synchCall" sendEvent="_payIn" receiveEvent="_payInsideReceive"/>
      <message xmi:type="uml:Message" xmi:id="_audit" name="log()" messageSort="asynchCall" sendEvent="_auditSend" receiveEvent="_auditOut"/>
      <message xmi:type="uml:Message" xmi:id="_paidInside" name="paid" messageSort="reply" sendEvent="_paidInsideSend" receiveEvent="_paidOut"/>
    </packagedElement>
    <packagedElement xmi:type="uml:Interaction" xmi:id="_checkingOut" name="Checkout">
      <ownedAttribute xmi:type="uml:Property" xmi:id="_customerPart" name="customer"/>
      <ownedAttribute xmi:type="uml:Property" xmi:id="_shopPart" name="shop"/>
      <lifeline xmi:type="uml:Lifeline" xmi:id="_customer" name="Customer" represents="_customerPart"/>
      <lifeline xmi:type="uml:Lifeline" xmi:id="_shop" name="Shop" represents="_shopPart"/>
      <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_buySend" covered="_customer" message="_buy"/>
      <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_buyReceive" covered="_shop" message="_buy"/>
      <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_paySend" covered="_shop" message="_pay"/>
      <fragment xmi:type="uml:InteractionUse" xmi:id="_payUse" covered="_shop" refersTo="_paying">
        <actualGate xmi:type="uml:Gate" xmi:id="_payUseIn" name="pay" message="_pay"/>
        <actualGate xmi:type="uml:Gate" xmi:id="_payUseOut" name="paid" message="_paid"/>
      </fragment>
      <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_paidReceive" covered="_shop" message="_paid"/>
      <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_doneSend" covered="_shop" message="_done"/>
      <fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="_doneReceive" covered="_customer" message="_done"/>
      <message xmi:type="uml:Message" xmi:id="_buy" name="buy()" messageSort="synchCall" sendEvent="_buySend" receiveEvent="_buyReceive"/>
      <message xmi:type="uml:Message" xmi:id="_pay" name="pay(30)" messageSort="synchCall" sendEvent="_paySend" receiveEvent="_payUseIn"/>
      <message xmi:type="uml:Message" xmi:id="_paid" name="paid" messageSort="reply" sendEvent="_payUseOut" receiveEvent="_paidReceive"/>
      <message xmi:type="uml:Message" xmi:id="_done" name="done" messageSort="reply" sendEvent="_doneSend" receiveEvent="_doneReceive"/>
    </packagedElement>
  </uml:Model>
</xmi:XMI>
`

/**
 * Enterprise Architect, XMI 2.1, with the looks of its diagram (made up from what Sparx's user guide
 * says of a diagram object's style, `BCol=n;BFol=n;LCol=n;LWth=n;`, a colour a decimal number with
 * red in its lowest byte and -1 the default, and from what an export of EA writes: an element's own
 * appearance, `BackColor=…;BorderColor=…;FontColor=…`, a connector's `appearance` with its
 * `linecolor` and `linewidth`, a link on a diagram an element of it whose style says its `Color` and
 * `LWidth`). Customer is green on the diagram (and orange of its own, which the diagram overrides),
 * its border red and its text blue; Order orange of its own; Party as EA draws it. The association
 * is red and two wide on the diagram, the generalization blue of its own. Two notes are on the
 * diagram, one linked to Order; Customer's own comment is not.
 */
export const EA_STYLED_XMI = `<?xml version="1.0" encoding="windows-1252"?>
<xmi:XMI xmi:version="2.1" xmlns:uml="http://schema.omg.org/spec/UML/2.1" xmlns:xmi="http://schema.omg.org/spec/XMI/2.1">
  <xmi:Documentation exporter="Enterprise Architect" exporterVersion="6.5"/>
  <uml:Model xmi:type="uml:Model" name="EA_Model" visibility="public">
    <packagedElement xmi:type="uml:Package" xmi:id="EAPK_SHOP" name="Shop" visibility="public">
      <packagedElement xmi:type="uml:Class" xmi:id="EAID_CUSTOMER" name="Customer" visibility="public">
        <ownedComment xmi:type="uml:Comment" xmi:id="EAID_OWN" body="Buys things">
          <annotatedElement xmi:idref="EAID_CUSTOMER"/>
        </ownedComment>
        <generalization xmi:type="uml:Generalization" xmi:id="EAID_GENERAL" general="EAID_PARTY"/>
      </packagedElement>
      <packagedElement xmi:type="uml:Class" xmi:id="EAID_ORDER" name="Order" visibility="public"/>
      <packagedElement xmi:type="uml:Class" xmi:id="EAID_PARTY" name="Party" visibility="public"/>
      <packagedElement xmi:type="uml:Association" xmi:id="EAID_PLACES" name="places" visibility="public">
        <memberEnd xmi:idref="EAID_dst_PLACES"/>
        <memberEnd xmi:idref="EAID_src_PLACES"/>
        <ownedEnd xmi:type="uml:Property" xmi:id="EAID_src_PLACES" association="EAID_PLACES"><type xmi:idref="EAID_CUSTOMER"/></ownedEnd>
        <ownedEnd xmi:type="uml:Property" xmi:id="EAID_dst_PLACES" association="EAID_PLACES"><type xmi:idref="EAID_ORDER"/></ownedEnd>
      </packagedElement>
      <ownedComment xmi:type="uml:Comment" xmi:id="EAID_FREE" body="Prices in EUR"/>
      <ownedComment xmi:type="uml:Comment" xmi:id="EAID_PAID" body="Paid first">
        <annotatedElement xmi:idref="EAID_ORDER"/>
      </ownedComment>
    </packagedElement>
  </uml:Model>
  <xmi:Extension extender="Enterprise Architect" extenderID="6.5">
    <elements>
      <element xmi:idref="EAID_CUSTOMER" xmi:type="uml:Class" name="Customer" scope="public">
        <style appearance="BackColor=10079487;BorderColor=-1;BorderWidth=-1;FontColor=-1;VSwimLanes=1;HSwimLanes=1;BorderStyle=0;"/>
      </element>
      <element xmi:idref="EAID_ORDER" xmi:type="uml:Class" name="Order" scope="public">
        <style appearance="BackColor=10079487;BorderColor=-1;BorderWidth=-1;FontColor=-1;VSwimLanes=1;HSwimLanes=1;BorderStyle=0;"/>
      </element>
      <element xmi:idref="EAID_PARTY" xmi:type="uml:Class" name="Party" scope="public">
        <style appearance="BackColor=-1;BorderColor=-1;BorderWidth=-1;FontColor=-1;VSwimLanes=1;HSwimLanes=1;BorderStyle=0;"/>
      </element>
    </elements>
    <connectors>
      <connector xmi:idref="EAID_PLACES">
        <appearance linemode="3" linecolor="-1" linewidth="0" seqno="0" headStyle="0" lineStyle="0"/>
      </connector>
      <connector xmi:idref="EAID_GENERAL">
        <appearance linemode="3" linecolor="16711680" linewidth="0" seqno="0" headStyle="0" lineStyle="0"/>
      </connector>
    </connectors>
    <diagrams>
      <diagram xmi:id="EAID_DIAGRAM_SHOP">
        <model package="EAPK_SHOP" localID="1" owner="EAPK_SHOP"/>
        <properties name="Shop" type="Logical"/>
        <elements>
          <element geometry="Left=100;Top=80;Right=210;Bottom=150;" subject="EAID_CUSTOMER" seqno="1" style="DUID=1A2B3C4D;BCol=13434828;BFol=16711680;LCol=255;LWth=1;"/>
          <element geometry="Left=360;Top=80;Right=470;Bottom=150;" subject="EAID_ORDER" seqno="2" style="DUID=2B3C4D5E;"/>
          <element geometry="Left=100;Top=260;Right=210;Bottom=330;" subject="EAID_PARTY" seqno="3" style="DUID=3C4D5E6F;BCol=-1;BFol=-1;LCol=-1;LWth=-1;"/>
          <element geometry="Left=360;Top=260;Right=470;Bottom=300;" subject="EAID_FREE" seqno="4" style="DUID=4D5E6F70;"/>
          <element geometry="Left=520;Top=80;Right=630;Bottom=120;" subject="EAID_PAID" seqno="5" style="DUID=5E6F7081;"/>
          <element geometry="SX=0;SY=0;EX=0;EY=0;Path=;" subject="EAID_PLACES" style="Mode=3;EOID=2B3C4D5E;SOID=1A2B3C4D;Color=255;LWidth=2;Hidden=0;"/>
          <element geometry="SX=0;SY=0;EX=0;EY=0;Path=;" subject="EAID_GENERAL" style=";Hidden=0;"/>
        </elements>
      </diagram>
    </diagrams>
  </xmi:Extension>
</xmi:XMI>
`

/**
 * MagicDraw / Cameo, XMI 2.5.1 with UMLDI, a comment on the diagram: a class, a comment of the model
 * that annotates it, each shown by a shape, the class's shape with a style of UMLDI (UML 2.5.1,
 * Annex B: a `UMLStyle` says a font's name and size, nothing more), and a comment no shape shows.
 */
export const CAMEO_NOTED_XMI = `<?xml version="1.0" encoding="UTF-8"?>
<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20131001" xmlns:umldi="http://www.omg.org/spec/UML/20131001/UMLDI" xmlns:dc="http://www.omg.org/spec/DD/20131001/DC">
  <xmi:Documentation>
    <xmi:exporter>MagicDraw Clean XMI Exporter</xmi:exporter>
  </xmi:Documentation>
  <uml:Model xmi:type="uml:Model" xmi:id="_model" name="Orders">
    <ownedComment xmi:type="uml:Comment" xmi:id="_note" body="Checked daily" annotatedElement="_order"/>
    <ownedComment xmi:type="uml:Comment" xmi:id="_hidden" body="Not on the diagram"/>
    <packagedElement xmi:type="uml:Class" xmi:id="_order" name="Order"/>
    <packagedElement xmi:type="uml:Class" xmi:id="_line" name="Line"/>
  </uml:Model>
  <umldi:UMLClassDiagram xmi:id="_structure" name="Structure" modelElement="_model">
    <ownedElement xmi:type="umldi:UMLShape" xmi:id="_orderShape" modelElement="_order">
      <bounds xmi:type="dc:Bounds" x="40" y="60" width="160" height="80"/>
      <localStyle xmi:type="umldi:UMLStyle" xmi:id="_orderStyle" fontName="Arial" fontSize="14"/>
    </ownedElement>
    <ownedElement xmi:type="umldi:UMLShape" xmi:id="_lineShape" modelElement="_line">
      <bounds xmi:type="dc:Bounds" x="300" y="60" width="160" height="80"/>
    </ownedElement>
    <ownedElement xmi:type="umldi:UMLShape" xmi:id="_noteShape" modelElement="_note">
      <bounds xmi:type="dc:Bounds" x="40" y="200" width="120" height="50"/>
    </ownedElement>
  </umldi:UMLClassDiagram>
</xmi:XMI>
`
