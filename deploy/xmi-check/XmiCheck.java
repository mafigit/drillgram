import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import org.eclipse.emf.common.util.*;
import org.eclipse.emf.ecore.*;
import org.eclipse.emf.ecore.resource.*;
import org.eclipse.emf.ecore.resource.impl.ResourceSetImpl;
import org.eclipse.emf.ecore.util.*;
import org.eclipse.emf.ecore.xml.type.AnyType;
import org.eclipse.uml2.uml.*;
import org.eclipse.uml2.uml.Package;
import org.eclipse.uml2.uml.resource.*;
import org.eclipse.uml2.uml.resources.util.UMLResourcesUtil;
import org.eclipse.uml2.uml.util.UMLUtil;

/**
 * Reads XMI 2.5.1 files of UML 2.5.1 with UMLDI as Eclipse UML2 reads OMG's XMI, and validates them.
 *
 * - The model: Eclipse UML2 5.5.3 (XMI2UMLResource) reads the file; EMF's Diagnostician with
 *   UML2's validator checks it (multiplicities, references and opposites, UML's constraints UML2
 *   implements). UML2 5.5.3 knows UML 2.5 (namespace 20131001), not 2.5.1 (20161101): the file's
 *   UML namespace is read as 2.5's. The file's own profiles are defined (Profile.define) and its
 *   stereotype applications read as their instances and checked too.
 * - The diagrams: OMG's own metamodels of UMLDI (UML 2.5.1, Annex B), DI and DC (Diagram
 *   Definition 1.1), given as the folder of UMLDI.xmi, DI.xmi and DC.xmi, are read with UML2 and
 *   made Ecore (UMLUtil.convertToEcore); a reference to an element of UML is one to UML2's. The
 *   file's diagrams are then read as instances of them and checked by EMF: their metaclasses,
 *   properties, multiplicities, containment and the types of what they refer to (modelElement).
 *   The OCL constraints of those metamodels are not evaluated.
 *
 * Usage: java -cp "out:jars/*" XmiCheck <folder of OMG's UMLDI.xmi, DI.xmi, DC.xmi> <file.xmi>...
 */
public class XmiCheck {
  static final String UML_251 = "http://www.omg.org/spec/UML/20161101";
  static final String UML_25 = "http://www.omg.org/spec/UML/20131001";

  static ResourceSet fresh() {
    ResourceSet rs = new ResourceSetImpl();
    UMLResourcesUtil.init(rs);
    rs.getResourceFactoryRegistry().getExtensionToFactoryMap().put("xmi", XMI2UMLResource.Factory.INSTANCE);
    return rs;
  }

  /** OMG's UMLDI, DI and DC as Ecore, registered by their namespaces; a reference to UML's metaclass is one to UML2's. */
  static List<EPackage> diagramInterchange(String folder) throws Exception {
    ResourceSet rs = fresh();
    Map<URI, URI> map = rs.getURIConverter().getURIMap();
    map.put(URI.createURI("http://www.omg.org/spec/DD/20131001/DI.xmi"), URI.createFileURI(new File(folder, "DI.xmi").getAbsolutePath()));
    map.put(URI.createURI("http://www.omg.org/spec/DD/20131001/DC.xmi"), URI.createFileURI(new File(folder, "DC.xmi").getAbsolutePath()));
    map.put(URI.createURI(UML_251 + "/UML.xmi"), URI.createURI(UMLResource.UML_METAMODEL_URI));
    Resource umldi = rs.getResource(URI.createFileURI(new File(folder, "UMLDI.xmi").getAbsolutePath()), true);
    if (!umldi.getErrors().isEmpty()) throw new IllegalStateException("UMLDI.xmi: " + umldi.getErrors());
    Map<String, String> options = new HashMap<>();
    for (String option : new String[] {
      UMLUtil.UML2EcoreConverter.OPTION__REDEFINING_PROPERTIES, UMLUtil.UML2EcoreConverter.OPTION__DERIVED_FEATURES,
      UMLUtil.UML2EcoreConverter.OPTION__SUBSETTING_PROPERTIES, UMLUtil.UML2EcoreConverter.OPTION__UNION_PROPERTIES,
      UMLUtil.UML2EcoreConverter.OPTION__DUPLICATE_FEATURES, UMLUtil.UML2EcoreConverter.OPTION__REDEFINING_OPERATIONS,
    }) options.put(option, UMLUtil.OPTION__PROCESS);
    List<EPackage> kept = new ArrayList<>();
    for (EPackage converted : UMLUtil.convertToEcore((Package) umldi.getContents().get(0), options)) {
      String uri = converted.getNsURI();
      if (uri.endsWith("/UMLDI") || uri.endsWith("/DI") || uri.endsWith("/DC")) kept.add(converted);
    }
    for (EPackage one : kept) {
      for (EClassifier classifier : one.getEClassifiers()) {
        if (!(classifier instanceof EClass type)) continue;
        // UMLDiagram is a PackageableElement of UML too: left out, as UML2's classes cannot be a supertype of a
        // class made at run time, and UML's derived ownedElement would hide UMLDI's own of that name.
        type.getESuperTypes().removeIf((general) -> general.getEPackage() != null && UML_25.equals(general.getEPackage().getNsURI()));
        for (EReference reference : type.getEReferences()) {
          EClassifier target = reference.getEType();
          if (target.getEPackage() != null && UML_25.equals(target.getEPackage().getNsURI())) reference.setEType(UMLPackage.eINSTANCE.getEClassifier(target.getName()));
        }
        // UML's primitive types as Ecore's, so that values and defaults are read.
        for (EAttribute attribute : type.getEAttributes()) {
          EClassifier given = attribute.getEType();
          if (given.getEPackage() == null || !given.getEPackage().getNsURI().contains("PrimitiveTypes")) continue;
          EClassifier ecore = switch (given.getName()) {
            case "Boolean" -> EcorePackage.Literals.EBOOLEAN;
            case "Integer", "UnlimitedNatural" -> EcorePackage.Literals.EINT;
            case "Real" -> EcorePackage.Literals.EDOUBLE;
            default -> EcorePackage.Literals.ESTRING;
          };
          attribute.setEType(ecore);
        }
      }
      EPackage.Registry.INSTANCE.put(one.getNsURI(), one);
      if (one.getNsURI().startsWith(UML_251)) EPackage.Registry.INSTANCE.put(one.getNsURI().replace(UML_251, UML_25), one);
    }
    return kept;
  }

  static Resource load(ResourceSet rs, String name, String text, List<String> problems) {
    Resource resource = rs.createResource(URI.createFileURI("/check/" + name));
    try {
      resource.load(new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8)), new HashMap<>());
    } catch (Exception e) {
      problems.add("load: " + e.getMessage());
    }
    for (Resource.Diagnostic d : resource.getErrors()) problems.add("error: " + d.getMessage() + " (line " + d.getLine() + ")");
    for (Resource.Diagnostic d : resource.getWarnings()) problems.add("warning: " + d.getMessage() + " (line " + d.getLine() + ")");
    return resource;
  }

  /**
   * UML2 splits UML 2.5's Activity::node and Activity::group (composite, opposite activity and
   * inActivity) into ownedNode and node, ownedGroup and group, and reads the nested elements of
   * canonical XMI into the first only: its own files write the second besides (node="...").
   * EMF's check of opposites then says the node and its activity do not refer to each other, of
   * any file without them, UML2's own too. Not a fault of the file: such a diagnostic of an
   * element and the activity that holds it is left out.
   */
  static boolean uml2Quirk(Diagnostic diagnostic) {
    List<?> data = diagnostic.getData();
    if (data.size() < 3 || !(data.get(0) instanceof EObject one) || !(data.get(2) instanceof EObject other)) return false;
    if (!(data.get(1) instanceof EReference feature) || feature.getEOpposite() == null) return false;
    if ((one instanceof ActivityNode || one instanceof ActivityGroup) && one.eContainer() == other && other instanceof Activity) return true;
    // Alike, UMLDI's ownedElement and owningElement redefine DI's: made Ecore, the redefining pair is not one
    // EMF pairs with the element's container. An element nested in another is owned by it in XMI.
    return one.eContainer() == other && !(one instanceof Element) && one.eContainmentFeature().getName().equals("ownedElement");
  }

  static String message(Diagnostic diagnostic) {
    String text = diagnostic.getMessage().replaceAll("org\\.eclipse\\.[a-z.0-9]+\\.([A-Za-z]+)Impl@[0-9a-f]+(\\{[^}#]*#([^}]*)\\})?", "$1 $3");
    return text.replaceAll("org\\.eclipse\\.emf\\.ecore\\.impl\\.DynamicEObjectImpl@[0-9a-f]+ \\(eClass: [^)]*\\(name: ([A-Za-z]+)\\)[^)]*\\)\\)", "$1");
  }

  public static void main(String[] args) throws Exception {
    List<EPackage> interchange = diagramInterchange(args[0]);
    Set<EPackage> interchangePackages = new HashSet<>(interchange);
    int bad = 0;
    for (String path : Arrays.copyOfRange(args, 1, args.length)) {
      List<String> problems = new ArrayList<>();
      String text = new String(Files.readAllBytes(Paths.get(path)), StandardCharsets.UTF_8).replace(UML_251 + "\"", UML_25 + "\"").replace(UML_251 + "/PrimitiveTypes.xmi", UML_25 + "/PrimitiveTypes.xmi").replace(UML_251 + "/UML.xmi", UML_25 + "/UML.xmi");
      String name = Paths.get(path).getFileName().toString();
      // First the profiles: defined, their stereotype applications are read on the second reading.
      ResourceSet rs = fresh();
      Resource first = load(rs, name, text, new ArrayList<>());
      for (EObject root : first.getContents()) {
        if (root instanceof Profile profile) {
          EPackage definition = profile.isDefined() ? profile.getDefinition() : profile.define();
          if (definition == null) problems.add("profile " + profile.getName() + " cannot be defined");
          else EPackage.Registry.INSTANCE.put(profile.getURI(), definition);
        }
      }
      Resource resource = load(rs, "read/" + name, text, problems);
      int elements = 0, applications = 0, diagrams = 0, shown = 0;
      for (Iterator<EObject> it = resource.getAllContents(); it.hasNext();) {
        EObject next = it.next();
        if (next instanceof Element) elements++;
        else if (interchangePackages.contains(next.eClass().getEPackage())) shown++;
        else if (next instanceof AnyType || next.eClass().getEPackage().getNsURI().contains("omg.org")) problems.add("not read as what it is: " + next.eClass().getName());
      }
      // What the reader did not know: an attribute or element of no property (but XMI's extensions, which are the writer's own).
      if (resource instanceof org.eclipse.emf.ecore.xmi.XMLResource xml) {
        for (Map.Entry<EObject, AnyType> unknown : xml.getEObjectToExtensionMap().entrySet()) {
          for (FeatureMap.Entry entry : unknown.getValue().getAnyAttribute()) problems.add("unknown attribute " + entry.getEStructuralFeature().getName() + " of " + unknown.getKey().eClass().getName());
          for (FeatureMap.Entry entry : unknown.getValue().getMixed()) {
            String tag = entry.getEStructuralFeature().getName();
            if (!tag.equals("Extension") && entry.getValue() instanceof EObject) problems.add("unknown element " + tag + " in " + unknown.getKey().eClass().getName());
          }
        }
      }
      for (EObject root : resource.getContents()) {
        if (root instanceof Element) continue;
        if (UMLUtil.getStereotype(root) != null) applications++;
        else if (interchangePackages.contains(root.eClass().getEPackage())) diagrams++;
        else problems.add("a root of no known metamodel: " + root.eClass().getEPackage().getNsURI() + "#" + root.eClass().getName());
      }
      System.out.println("== " + name + ": " + elements + " UML elements, " + applications + " stereotype applications, " + diagrams + " diagrams of UMLDI with " + shown + " elements of UMLDI and DC");
      Diagnostician diagnostician = new Diagnostician();
      for (EObject root : resource.getContents()) {
        Diagnostic diagnostic = diagnostician.validate(root);
        for (Diagnostic child : diagnostic.getChildren()) if (child.getSeverity() >= Diagnostic.WARNING && !uml2Quirk(child)) problems.add("validate: " + message(child));
      }
      for (EObject proxy : EcoreUtil.UnresolvedProxyCrossReferencer.find(rs).keySet()) problems.add("unresolved: " + EcoreUtil.getURI(proxy));
      for (String p : problems) System.out.println("   " + p);
      if (!problems.isEmpty()) bad++;
    }
    int files = args.length - 1;
    System.out.println(bad == 0 ? "all " + files + " files read and valid" : bad + " of " + files + " files with problems");
    System.exit(bad == 0 ? 0 : 1);
  }
}
