# An independent reader of Drillgram's XMI (issue #43): Eclipse UML2 5.5.3 (the release of
# 2022-11-16, R202211161811) on EMF, headless, with OMG's own metamodels of UMLDI (UML 2.5.1),
# DI and DC (Diagram Definition 1.1). XmiCheck.java says what it reads and checks; check (beside
# this file) builds it and runs it. Nothing of it is in the app: the jars (EPL-2.0) and OMG's files
# are fetched into this image only, each by its checksum, and never into the repository.
# Build from this folder: deploy/xmi-check/check
FROM eclipse-temurin:21-jdk@sha256:c861c938f5ca89b5f2c22ac53d1dc270a1b029bace4fbccb6aa7966d569656d0
WORKDIR /check
RUN set -eu; mkdir jars omg; \
  uml2=https://download.eclipse.org/modeling/mdt/uml2/updates/5.5/R202211161811/plugins; \
  emf=https://repo1.maven.org/maven2/org/eclipse/emf; \
  fetch() { curl -fsSL --retry 3 -o "$2" "$1"; echo "$3  $2" | sha256sum -c -; }; \
  fetch $uml2/org.eclipse.uml2.uml_5.5.0.v20221116-1811.jar jars/uml.jar b570e1eddcd69f3bf3844f290e75cdabd6dc00c94de61ba9a323e14d36647065; \
  fetch $uml2/org.eclipse.uml2.uml.resources_5.5.0.v20221116-1811.jar jars/uml.resources.jar 036a7d10a5fa2ed00fdda39f6be8ec6b412b264219521b50bc3555a769998bac; \
  fetch $uml2/org.eclipse.uml2.uml.profile.standard_1.5.0.v20221116-1811.jar jars/uml.profile.standard.jar 54a6b4b9664ceddb4114401a485287bdeb110ab66215f34a2e224b745f2f43d7; \
  fetch $uml2/org.eclipse.uml2.common_2.5.0.v20221116-1811.jar jars/uml2.common.jar f69dc6416c0bc9832291ad79d24aa35d209a8f1e203a9e3e863643c69810fe7e; \
  fetch $uml2/org.eclipse.uml2.types_2.5.0.v20221116-1811.jar jars/uml2.types.jar 920f5b5d0370da5c633225baaae7fe34a5553d7e682d587966ab0da019be51dd; \
  fetch $emf/org.eclipse.emf.common/2.40.0/org.eclipse.emf.common-2.40.0.jar jars/emf.common.jar dc83b2763df13693292765c45e6607ef61d082175ffdb56e2a646a813e160b58; \
  fetch $emf/org.eclipse.emf.ecore/2.38.0/org.eclipse.emf.ecore-2.38.0.jar jars/emf.ecore.jar 7225d26adb15d7a7cec4efac37d272eca9a0865c64d15d6fcbda1d7455b2314f; \
  fetch $emf/org.eclipse.emf.ecore.xmi/2.39.0/org.eclipse.emf.ecore.xmi-2.39.0.jar jars/emf.ecore.xmi.jar f9340cbec677ea84b9dbb35717d62efc188bd8bc45eba11eaf2b7cc606ff413d; \
  fetch $emf/org.eclipse.emf.ecore.change/2.17.0/org.eclipse.emf.ecore.change-2.17.0.jar jars/emf.ecore.change.jar e9937754f30ad37482aa40903f77ffe66c3653720c4c16410e828d445e3b31a1; \
  fetch $emf/org.eclipse.emf.mapping.ecore2xml/2.14.0/org.eclipse.emf.mapping.ecore2xml-2.14.0.jar jars/emf.mapping.ecore2xml.jar 40c7de71d789c54a41413be27d2120f1d48f0170928a5a43fdd3dcf5b492f8bb; \
  fetch https://www.omg.org/spec/UML/20161101/UMLDI.xmi omg/UMLDI.xmi 5ac8d9414ccfdbca156fc33aeb45b5a36502c33fea391a0fa8bf7b8b1529124c; \
  fetch https://www.omg.org/spec/DD/20131001/DI.xmi omg/DI.xmi f421d673d13fcde22781b2f12a8887af98cf5970b9b910aca13d8b20f27812d4; \
  fetch https://www.omg.org/spec/DD/20131001/DC.xmi omg/DC.xmi e6fc3b4aed32e8a9b07a4188c14f693fa3e52b01e25619d7741d3fcda7459066
COPY XmiCheck.java .
RUN javac -nowarn -cp 'jars/*' -d out XmiCheck.java
# The files to read come in on stdin as a tar of .xmi files, so the check runs where the Docker
# daemon cannot see this machine's folders.
ENTRYPOINT ["sh", "-c", "mkdir -p /files && cd /files && tar x && exec java -cp '/check/out:/check/jars/*' XmiCheck /check/omg $(find /files -name '*.xmi' | sort)"]
