# The official examples check of SysML v2 (SysML 10/10, issue #102): the SysML v2 Release of tag
# 2026-10 and the pilot implementation it names (its install/jupyter/install.sh: the Jupyter kernel
# 0.64.0, the asset of the pilot's release 2026-10 on GitHub), each fetched by its checksum while
# this image is built. Nothing of them is in the app or the repository (EPL-2.0, #91). The pilot
# runs headless: SysmlCheck.java calls its SysMLInteractive, as the kernel does, with the library
# the kernel ships. check (beside this file) builds the image and runs it.
# Build from this folder: deploy/sysml-check/check
FROM eclipse-temurin:21-jdk@sha256:c861c938f5ca89b5f2c22ac53d1dc270a1b029bace4fbccb6aa7966d569656d0
WORKDIR /check
RUN set -eu; \
  fetch() { curl -fsSL --retry 3 -o "$2" "$1"; echo "$3  $2" | sha256sum -c -; }; \
  fetch https://codeload.github.com/Systems-Modeling/SysML-v2-Release/tar.gz/refs/tags/2026-10 release.tar.gz ea2fcf10c4912399586cb0b7509cded758094df11fffa3d9f933ac0c8305232c; \
  mkdir release; \
  tar -xzf release.tar.gz -C release --strip-components=1 SysML-v2-Release-2026-10/sysml SysML-v2-Release-2026-10/kerml SysML-v2-Release-2026-10/sysml.library SysML-v2-Release-2026-10/install/jupyter/install.sh SysML-v2-Release-2026-10/LICENSE; \
  rm release.tar.gz; \
  pilot=$(sed -n 's/^SYSML_VERSION="\(.*\)"$/\1/p' release/install/jupyter/install.sh); \
  [ "$pilot" = 0.64.0 ] || { echo "the Release names the pilot $pilot, not 0.64.0" >&2; exit 1; }; \
  fetch https://github.com/Systems-Modeling/SysML-v2-Pilot-Implementation/releases/download/2026-10/jupyter-sysml-kernel-0.64.0.zip kernel.zip f6d1a50d1446396c8a1c060d84a448fbb498f178ceea99d7e232a50354afa7ac; \
  mkdir pilot; cd pilot; jar xf ../kernel.zip; cd ..; rm kernel.zip; \
  ls pilot/sysml/jupyter-sysml-kernel-0.64.0-all.jar pilot/sysml/sysml.library >/dev/null
COPY SysmlCheck.java .
RUN javac -nowarn -cp 'pilot/sysml/*' -d out SysmlCheck.java
COPY gaps.tsv .
# `corpus`: the Release's files to read, as a tar on stdout. Else the check: read.check.ts's
# read.tsv, our samples and the rewritten examples come in on stdin as a tar, so it runs where the
# Docker daemon cannot see this machine's folders.
ENTRYPOINT ["sh", "-c", "if [ \"${1:-}\" = corpus ]; then exec tar c -C /check/release sysml kerml sysml.library; fi; mkdir -p /files && cd /files && tar x && exec java -cp '/check/out:/check/pilot/sysml/*' SysmlCheck /check/pilot/sysml/sysml.library /check/release /files /check/gaps.tsv", "sysml-check"]
