import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.stream.*;
import org.eclipse.xtext.diagnostics.Severity;
import org.eclipse.xtext.validation.Issue;
import org.omg.sysml.interactive.SysMLInteractive;
import org.omg.sysml.interactive.SysMLInteractiveResult;

/**
 * The official examples check of SysML v2 (SysML 10/10): judges what read.check.ts found and has the
 * pilot implementation of the same release read what we write, then prints the table.
 *
 * - Read: `read.tsv`, a row for each file of the Release (read with our parser, printed back byte
 *   for byte, imported), as read.check.ts wrote it in the app's image.
 * - Write: the pilot (SysMLInteractive of the Jupyter kernel, with its standard library loaded) reads
 *   each of our samples (`samples/`) and must report no error. It reads each example of the Release
 *   rewritten by our text editor (`rewritten/`) and must report no error the example as published
 *   does not have already: many examples import others, which the pilot, reading one file at a
 *   time, does not find.
 * - A failure that is a known gap (`gaps.tsv`: the file, a tab, why) is listed, not failed; a gap
 *   that no longer fails is a failure, so the list stays true.
 *
 * Usage: java -cp "out:<pilot>/*" SysmlCheck <the pilot's sysml.library> <the Release> <files> <gaps.tsv>
 */
public class SysmlCheck {
  static final PrintStream OUT = System.out;
  static final PrintStream QUIET = new PrintStream(OutputStream.nullOutputStream());

  record Failure(String file, String production, String detail) {}

  static final List<Failure> failures = new ArrayList<>();

  /** A row of the table: one folder of the Release and one extension, or our samples. */
  static final class Row {
    final String name;
    int files, read, identical, imported, importable, accepted, offered;
    Row(String name) { this.name = name; }
  }

  public static void main(String[] args) throws Exception {
    Path library = Path.of(args[0]), release = Path.of(args[1]), files = Path.of(args[2]), gapsFile = Path.of(args[3]);
    Map<String, Row> rows = new LinkedHashMap<>();
    for (String name : List.of("sysml/ (.sysml)", "kerml/ (.kerml)", "sysml.library/ (.sysml)", "sysml.library/ (.kerml)", "our samples (.sysml)")) rows.put(name, new Row(name));

    // Read: what our parser and import did with the Release.
    List<String> lines = Files.readAllLines(files.resolve("read.tsv"), StandardCharsets.UTF_8);
    for (String line : lines.subList(1, lines.size())) {
      String[] cells = line.split("\t", -1);
      String file = cells[0];
      Row row = rows.get(file.substring(0, file.indexOf('/') + 1) + " (" + file.substring(file.lastIndexOf('.')) + ")");
      row.files++;
      if (cells[1].equals("yes")) row.read++;
      if (cells[2].equals("yes")) row.identical++;
      if (!cells[3].equals("-")) row.importable++;
      if (cells[3].equals("yes")) row.imported++;
      boolean ok = cells[1].equals("yes") && cells[2].equals("yes") && !cells[3].equals("no") && !cells[4].equals("no");
      if (!ok) failures.add(new Failure(file, ours(cells[5]), cells[5]));
    }

    // Write: the pilot reads what we wrote.
    SysMLInteractive pilot = quietly(() -> {
      SysMLInteractive instance = SysMLInteractive.getInstance();
      instance.loadLibrary(library.toString() + "/");
      return instance;
    });
    Row samples = rows.get("our samples (.sysml)");
    for (Path path : sysmlFiles(files.resolve("samples"))) {
      samples.files++; samples.read++; samples.identical++; samples.importable++; samples.imported++; samples.offered++;
      List<Issue> errors = errors(pilot, Files.readString(path));
      if (errors.isEmpty()) samples.accepted++;
      for (Issue issue : errors) failures.add(new Failure("samples/" + files.resolve("samples").relativize(path), pilot(issue), describe(issue)));
    }
    Row examples = rows.get("sysml/ (.sysml)");
    Path rewritten = files.resolve("rewritten");
    for (Path path : sysmlFiles(rewritten)) {
      String relative = rewritten.relativize(path).toString();
      examples.offered++;
      List<Issue> errors = errors(pilot, Files.readString(path));
      if (!errors.isEmpty()) {
        // Only errors the example as published does not have count.
        Map<String, Integer> before = new HashMap<>();
        for (Issue issue : errors(pilot, Files.readString(release.resolve("sysml").resolve(relative)))) before.merge(key(issue), 1, Integer::sum);
        List<Issue> added = new ArrayList<>();
        for (Issue issue : errors) {
          if (before.getOrDefault(key(issue), 0) > 0) before.merge(key(issue), -1, Integer::sum);
          else added.add(issue);
        }
        errors = added;
      }
      if (errors.isEmpty()) examples.accepted++;
      for (Issue issue : errors) failures.add(new Failure("rewritten/sysml/" + relative, pilot(issue), describe(issue)));
    }

    // Known gaps: listed by file, not failed.
    Map<String, String> gaps = new LinkedHashMap<>();
    for (String line : Files.readAllLines(gapsFile, StandardCharsets.UTF_8)) {
      if (line.isBlank() || line.startsWith("#")) continue;
      String[] cells = line.split("\t", 2);
      gaps.put(cells[0], cells.length > 1 ? cells[1] : "");
    }
    Set<String> failing = failures.stream().map(Failure::file).collect(Collectors.toSet());
    List<Failure> real = failures.stream().filter(failure -> !gaps.containsKey(failure.file())).collect(Collectors.toList());
    for (String gap : gaps.keySet()) {
      if (!failing.contains(gap)) real.add(new Failure(gap, "a known gap that no longer fails", "take it out of deploy/sysml-check/gaps.tsv"));
    }

    OUT.println();
    OUT.println("SysML v2 official examples check: Release 2026-10, pilot implementation 0.64.0");
    OUT.println();
    OUT.printf("| %-24s | %5s | %5s | %14s | %9s | %15s |%n", "Files", "Count", "Read", "Byte-identical", "Imported", "Pilot accepted");
    OUT.printf("| %-24s | %5s | %5s | %14s | %9s | %15s |%n", "-".repeat(24), "-".repeat(5), "-".repeat(5), "-".repeat(14), "-".repeat(9), "-".repeat(15));
    for (Row row : rows.values()) {
      OUT.printf("| %-24s | %5d | %5d | %14d | %9s | %15s |%n", row.name, row.files, row.read, row.identical,
        row.importable == 0 ? "-" : String.valueOf(row.imported),
        row.offered == 0 ? "-" : row.accepted + " of " + row.offered);
    }
    OUT.println();
    OUT.println("Pilot accepted: our samples as written; the examples of sysml/ after our text editor rewrote them (a layout, a doc, a multiplicity, a member), with no error they did not have before.");
    OUT.println();
    if (real.isEmpty()) OUT.println("Failures by production: none");
    else {
      OUT.println("Failures by production:");
      Map<String, List<Failure>> grouped = real.stream().collect(Collectors.groupingBy(Failure::production, TreeMap::new, Collectors.toList()));
      grouped.forEach((production, list) -> {
        OUT.printf("  %4d  %s%n", list.size(), production);
        list.stream().limit(5).forEach(failure -> OUT.printf("          %s: %s%n", failure.file(), failure.detail()));
        if (list.size() > 5) OUT.printf("          … and %d more%n", list.size() - 5);
      });
    }
    if (!gaps.isEmpty()) {
      OUT.println();
      OUT.println("Known gaps (deploy/sysml-check/gaps.tsv):");
      gaps.forEach((file, why) -> OUT.printf("  %s: %s%n", file, why));
    }
    OUT.println();
    OUT.println(real.isEmpty() ? "sysml-check: passed" : "sysml-check: failed, " + real.size() + " failure(s)");
    System.exit(real.isEmpty() ? 0 : 1);
  }

  interface Work<T> { T run() throws Exception; }

  /** The pilot prints what it reads: keep it off the table. */
  static <T> T quietly(Work<T> work) throws Exception {
    System.setOut(QUIET);
    try { return work.run(); } finally { System.setOut(OUT); }
  }

  /** The errors the pilot reports on a text, read alone with the library; an exception is one too. */
  static List<Issue> errors(SysMLInteractive pilot, String text) throws Exception {
    SysMLInteractiveResult result = quietly(() -> pilot.process(text, false));
    List<Issue> errors = new ArrayList<>();
    for (Issue issue : result.getIssues()) if (issue.getSeverity() == Severity.ERROR) errors.add(issue);
    if (result.getException() != null) {
      Issue.IssueImpl thrown = new Issue.IssueImpl();
      thrown.setSeverity(Severity.ERROR);
      thrown.setCode("exception");
      thrown.setMessage(String.valueOf(result.getException()));
      errors.add(thrown);
    }
    return errors;
  }

  static String key(Issue issue) { return issue.getCode() + " " + issue.getMessage(); }

  static String describe(Issue issue) { return "line " + issue.getLineNumber() + ": " + issue.getMessage(); }

  /** A failure of the pilot, by what it checks: a syntax error, a reference not found, a validation. */
  static String pilot(Issue issue) {
    String code = String.valueOf(issue.getCode());
    return "pilot: " + code.substring(code.lastIndexOf('.') + 1);
  }

  /** A failure of ours, by its step and its message without the place: "read: Expected ';' …". */
  static String ours(String problem) {
    return problem.replaceFirst("Line \\d+, column \\d+: ", "").replaceFirst("from line \\d+", "from a line");
  }

  static List<Path> sysmlFiles(Path folder) throws IOException {
    if (!Files.isDirectory(folder)) return List.of();
    try (Stream<Path> walk = Files.walk(folder)) {
      return walk.filter(path -> path.toString().endsWith(".sysml")).sorted().collect(Collectors.toList());
    }
  }
}
