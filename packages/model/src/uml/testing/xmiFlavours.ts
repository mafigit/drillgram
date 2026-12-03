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
