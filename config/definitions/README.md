# XML definitions — Yappari JS

The application reads `index.json` whenever File → Custom format, xml opens, and once per session for File → Auto (and dropped files), which uses every preset that has a `<detect>` section. It displays the listed XML filenames alphabetically and fetches a definition when selected. Nothing is hardcoded in JavaScript. The paths are relative to the application, so repository subpaths on GitHub Pages work.

To add a preset:

1. Create or download an XML definition using the dialog.
2. Put it in `config/definitions/`.
3. Add its filename to `index.json` under `definitions` (valid JSON, no trailing comma).
4. Publish both files and reopen the dialog. No GitHub Actions are required.

Save definition downloads a file; it does not write to your hosted folder or modify the index. Unlisted files are ignored.

Without a folder of your own to publish (the program opened from GitHub Pages, or `index.html` opened from disk), keep your definitions in the browser instead: see [My definitions](#my-definitions-kept-by-the-browser) below.

There is one version of the format, 3. A definition of version 1 or 2 is refused; write `version="3"` in its `<impedanceFormat>`, and leave the rest as it is.

## Generic table schema

```xml
<?xml version="1.0" encoding="UTF-8"?>
<impedanceFormat version="3">
  <description>Example magnitude and phase export</description>
  <table delimiter="tab" decimalSeparator="." commentPrefix="#" missingValues="NA;NaN;N/A"/>
  <datasets mode="repeatedHeader">
    <header match="startsWith">Measurement:</header>
    <label source="afterHeader" length="0"/>
    <endMarker>End measurement</endMarker>
    <skipLines afterHeader="1" beforeEnd="0" footerPolicy="keepNumeric"/>
  </datasets>
  <columns numbering="1" representation="polar">
    <frequency column="1" unit="kHz"/>
    <magnitude column="2" unit="kOhm"/>
    <phase column="3" unit="deg"/>
  </columns>
  <invalidRows action="skipAndReport"/>
</impedanceFormat>
```

For Cartesian data, replace the columns section with:

```xml
<columns numbering="1" representation="cartesian">
  <frequency column="1" unit="Hz"/>
  <real column="2" unit="Ohm.cm2"/>
  <imaginary column="3" unit="Ohm.cm2" sign="Zi"/>
</columns>
```

Use `sign="-Zi"` when the input column contains the negative of the imaginary component. Real and imaginary units must match, as names: `ohm` beside `Ohm` is the same unit, `V/A` beside `Ohm` is refused. Polar magnitude must be nonnegative. The data are
converted to Hz and Ω, with the measured imaginary sign, before import. For a unit with an area or a length (`Ohm.cm2`, `Ohm.cm`) the program asks
for the electrode area, and the thickness, after reading.

**Units.** The definition decides: its units count, and Hz, Ω and degrees when it gives none. When the headings, a line of units or the text above
the numbers say otherwise, the file is read as the definition says, and a message in the Log tells the difference (also when the
sign of a heading such as `-Zi` differs from `sign`, or when the headings of the chosen columns name something else than f, Zr and Zi). Two names of one unit (`V/A` and `Ohm`) are no difference. A definition cannot reverse a phase: for a
column of −phase a message says that the sign of Zi is wrong, and the reader `columnHeaders` reads such a file. The specialized layouts below take the units from the file instead.

| Setting | Accepted values / behaviour |
|---|---|
| Root version | `3`; any other version is refused |
| Dataset mode | `single`, `repeatedHeader`, `blankLines`; default `single` when omitted in XML |
| Header match | `contains` (default), `startsWith`, `exact`; case-sensitive and line-based; spaces significant |
| Header | Required for repeatedHeader; ignored in other modes; preceding text is discarded |
| Label source | `afterHeader` (default), `index`; only meaningful in repeatedHeader mode |
| Label length | Nonnegative integer; 0 keeps the full label; index mode uses zero-based block numbers |
| End marker | Optional literal substring; excludes the marker and following lines until a new block begins |
| Skip lines | Nonnegative integers per block. afterHeader counts physical lines after the header, or from the block start in other modes. beforeEnd counts physical lines before the next header, end marker, or end of file, after trailing blank lines are removed |
| Footer policy | `keepNumeric` (default): retain the candidate footer if all its rows parse as data; `always`: always remove the count |
| Delimiter | `tab` (default), `space` (whitespace), `comma`, `semicolon`, `auto` |
| Decimal separator | `.`, `,`, `auto` (default: the sign is found from the numbers of each block; where they do not tell, a lone comma is a decimal comma unless the delimiter is comma). `,` also takes points that group thousands (`1.234,5`) |
| Comments | Optional whole-line prefix, checked after trimming leading whitespace |
| Missing values | Semicolon-separated, case-insensitive markers; defaults to `NA;NaN;N/A`; blank fields are always missing |
| Columns | Three distinct positive integer positions, numbered from 1; no 255 limit |
| Frequency unit | `Hz` (default), `kHz`, `MHz`, `mHz`, `rad/s`, or another unit of frequency that the program reads |
| Impedance unit | `Ohm` (default), with a prefix (`kOhm`, `MOhm`, `mOhm`), and with an area or a length (`Ohm.cm2`, `kOhm.cm2`, `Ohm.m2`, `Ohm.cm`, `Ohm.m`); any spelling of the table in the section Units of the main README. M is mega, m is milli |
| Phase unit | `deg` (default), `rad`, or another unit of the phase that the program reads (`mrad`, `mdeg`); the dialog offers degrees and radians, and shows another unit when a definition has it. A message says so when the headings name the other unit, or when the values fit it better (degrees that never exceed 1.7, radians above 6.5) |
| Invalid rows | `skipAndReport` (default), `error`; blank/comment lines are ignored; nonpositive frequency is invalid |

Quoted fields and doubled quotes are supported with tab, comma and semicolon delimiters, including quoted decimal commas. Multiline quoted fields are not supported. Thousands separators are read (`1,234.5`, `1.234,5`, `100 000`). With `decimalSeparator="auto"` the decimal sign is found from the numbers of the block, as the main README describes. Whitespace-delimited fields cannot contain quoted spaces. Automatic delimiter detection is heuristic; choose an explicit delimiter for unusual data.

The root and columns are required. Other elements may be omitted to use defaults. Representation is inferred from a magnitude element if not explicitly set. Unknown elements/attributes, duplicate elements and incompatible columns are rejected. DTDs are not accepted. Escape XML special characters (`&amp;`, `&lt;`, etc.). Use the dialog's preview to verify dataset boundaries and first-point values.

The generic table layout does not support column-name mapping, grouping by column values (use the `columnHeaders` reader with `<groupBy>`, below), metadata extraction, uncertainty/mask columns, units taken from the headings, or arbitrary formulas. Specialized layouts below handle their own fixed structures. These can be added in a later schema revision; they must not be inserted as unrecognized fields.

Only this native XML is read; the LabVIEW XML, INI and JSON definitions of Yappari 5.1 are rejected. XML parsing uses the browser DOMParser; the numerical readers are DOM-free.


## Specialized layouts

These definitions select built-in readers for structures that are not generic three-column tables.
The dialog shows File layout, Description and the five Detect fields; generic table fields are hidden because they do not apply.
*Yappari JS Save data* additionally shows **Impedance to load**, and *Table with column headers* shows **Group rows by column**,
**Name datasets by column** and **Name suffix**.

```xml
<impedanceFormat version="3" reader="mfliCsv">
  <description>LabOne sweeper CSV</description>
</impedanceFormat>
```

Reader values:

- `mfliCsv`: MFLI/MFIA LabOne CSV, one row per quantity and chunk, including frequency/grid and realz/imagz or absz/phasez (radians). Units fixed by the format: Hz, Ω, radians (a unit behind the name of the phase counts before: `phasez (deg)`). Standard deviations: `realzstddev` and `imagzstddev`, or else those of |Z| and the phase, `abszstddev` and `phasezstddev`. A LabOne table whose line of headings begins with `chunk` and has one column per quantity is read by its headings, with their units; for any other table use `columnHeaders`. Points still `nan` are skipped and reported. Incomplete exports without frequency and impedance cannot be read.
- `zview`: MFLI ZView text / ZView .z: each block of numbers a dataset; f, Zr and Zi by the headings above it (`Freq(Hz)`, `Z'(a)`, `Z''(b)`), or without headings in columns 1, 5 and 6 (1, 2 and 3 when the rows have fewer than six numbers). Hz and Ω, unless the headings or a line of units name another unit. A file that ZView did not write is read as a plain table, as *Auto* reads one (by its headings, or without usable headings as blocks of three numbers), except a table without headings and with six columns or more, which is taken for the layout of ZView. The files of other instruments and the definitions with `<detect>` rules are not recognised by this reader.
- `yappariJS`: Save data exports. Add `source="auto"`, `source="measured"` or `source="model"` on the root. Auto prefers measured per dataset, falling back to model only when measured headings are absent. Explicit choices require the selected pair in every dataset. All four Save data delimiters are supported. Every heading must give Z in Ohm (`Zr/Ohm`), as Save data writes it.
- `gamryDTA`: Gamry DTA, every `ZCURVE TABLE` section, columns found by heading, units from the units row.
- `biologicMPT`: BioLogic EC-Lab ASCII `.mpt`, split by cycle number, units from the headings (`freq/Hz`, `Re(Z)/Ohm`).
- `versaPar`: VersaStudio `.par`, each `<Segment>` with impedance (or E and I) columns; Hz and Ω, fixed by the format.
- `columnHeaders`: any table whose headings name frequency and Zr/Zi or |Z|/phase, in English, French, German, Spanish or Italian (File → Table with column headers), with the units of the headings or of a line of units under or above them.
  An optional `<groupBy>` splits the rows into datasets by the value of a column (see below).
- `table` (default when reader is absent): the generic schema above.

```xml
<impedanceFormat version="3" reader="yappariJS" source="model">
  <description>Read calculated impedance from Save data</description>
</impedanceFormat>
```

The Yappari JS reader restores names, units, the correction factor and masks, retains uncertainties for measured data,
and excludes DRT sections. Its heading-based selection handles optional sigma columns and model-only exports.

### Grouping rows by a column (`columnHeaders`)

Specialized layouts allow only the description and detect elements, not generic table/columns/datasets settings.
The one exception is `<groupBy>` in a `columnHeaders` definition:

```xml
<impedanceFormat version="3" reader="columnHeaders">
  <description>SP2M HP 4192A workbench CSV, one dataset per sweep, named by bias</description>
  <groupBy heading="outer_index" labelHeading="bias_v" labelSuffix="V"/>
</impedanceFormat>
```

| Attribute | Meaning |
|---|---|
| `heading` | Required. Rows with the same value in this column form one dataset, in the order the values first appear. An empty field is a value too, so a file whose column is empty on every row gives one dataset |
| `labelHeading` | Optional. The value of this column in the first row of each dataset names it `<file name>_<value><labelSuffix>`. When absent, the `heading` value is used |
| `labelSuffix` | Optional text after the value, e.g. `V` for `run_0V`, `run_1.5V` |

Naming rules:

- Headings are compared like the column-header reader does: case and spaces are ignored.
- Numeric values are written with at most 6 significant digits (`1.5000000000000002` gives `1.5`).
- A label met a second time (the same bias in a later sweep) gets the dataset number added (`run_0V_2`).
- A dataset whose label field is empty is numbered (`run_0`, `run_1` …); when it is the only dataset of the
  file, it takes the file name alone (`run`).
- A missing `heading` or `labelHeading` column is an error.

In the dialog these are the fields **Group rows by column**, **Name datasets by column** and **Name suffix**.

### HP 4192A workbench CSV (`SP2M_HP4192a.xml`)

The preset reads the `.csv` files written by the HP 4192A workbench software (the `hp4192a-workbench` program of
the HP4192A repository). Such a file starts with `# header:` and `# footer:` JSON lines, then the column headings
`index,outer_index,inner_index,frequency_hz,bias_v,…,z_re_ohm,z_im_ohm,…` and one row per point. Frequency, Zr
and Zi are taken from `frequency_hz`, `z_re_ohm` and `z_im_ohm` (Hz and Ω, named in the headings), and their standard deviations as
half of the expanded uncertainties `u_z_re_ohm_k2` and `u_z_im_ohm_k2`; the other columns (`acquisition_valid`, raw replies …) are not read. File, Auto recognises the file from `"softwareName":"hp4192a-workbench"`
and the heading line.

| Measurement | `outer_index`, `bias_v` in the file | Datasets |
|---|---|---|
| Frequency sweep, bias off | both empty | one, named after the file: `run` |
| Frequency sweep at a fixed bias | `outer_index` empty, `bias_v` the bias | one: `run_1.5V` |
| Frequency sweep inside a bias sweep | sweep number, bias of the sweep | one per bias: `run_0V`, `run_1.5V`, `run_3V` |
| Frequency sweep inside a level sweep | sweep number, empty (or the fixed bias) | one per level: `run_0`, `run_1` … (or `run_1.5V`, `run_1.5V_1` …) |

`run` stands for the file name without its extension, e.g. `sp2m_hp4192a-20261201`, which gives the dataset `sp2m_hp4192a-20261201_0V`.

### SP2M Z-MFLI-HT4 workstation CSV (`SP2M_ZHT_Mfli.xml`)

The preset reads the **CSV points** file saved on the Data page of the MFIA impedance workstation
(the Z_MFLI_HT4 program): one row per point, with the column headings
`run,seq,spectrum,label,step,repeat,measurement,point,…,f_Hz,Z_re_ohm,Z_im_ohm,…,left_out,…`. Frequency, Zr and
Zi are taken from `f_Hz`, `Z_re_ohm` and `Z_im_ohm` (Hz and Ω, named in the headings), and their standard deviations from
`sd_re_ohm` and `sd_im_ohm`; the other columns (temperatures, bias, drive, flags …) are not read. Each spectrum (`spectrum`) is one dataset, named `<file name>_<label>`. The workstation writes in
`label` the temperature of the spectrum (the mean of the temperatures measured during it, else the one at its
start, to 0.1 K) when it has one, its bias (`0V` with the bias off), and its measurement step when the plan has
several. A point with `left_out` = `true` (left out by the revision in force on the workstation) is
read as a masked point. File, Auto recognises the file from its heading line.

| Run | `label` | Datasets |
|---|---|---|
| Setpoints 200, 220 K, bias list 0 and 1.5 V | `200.0K_0V`, `200.0K_1.5V` … | `run_200.0K_0V`, `run_200.0K_1.5V`, `run_220.0K_0V` … |
| Temperature ramp, bias off | `250.2K_0V`, `260.4K_0V` … | `run_250.2K_0V`, `run_260.4K_0V` … |
| Three spectra at a steady temperature, bias off | `294.2K_0V` (each) | `run_294.2K_0V`, `run_294.2K_0V_1`, `run_294.2K_0V_2` |
| Two measurement steps at 300 K, 1 V | `300.0K_1V_m1`, `300.0K_1V_m2` | `run_300.0K_1V_m1`, `run_300.0K_1V_m2` |
| No controller, bias list | `0V`, `1.5V` … | `run_0V`, `run_1.5V` … |

`run` stands for the file name without its extension (the workstation proposes the sample name). A label met a
second time (the same temperature and bias) gets the dataset number added (`run_294.2K_0V_1`, `run_200.0K_0V_4`).

### Presets and local use

There are eight indexed presets, all with detection rules.

For a double-clicked file:// index.html, use Load definition to select XML manually, or keep the definition in the browser (below). Automatic index/XML
fetching requires HTTP(S). See the main README section on local versus server use.

### My definitions, kept by the browser

**Keep in My definitions**, in the dialog File → Custom format, xml, keeps the settings of the dialog in the browser, under their Description, which is
their name. Such a definition needs no folder and no `index.json`:

- the list *Definition* of the dialog shows it in the group *My definitions, kept by this browser*, above the presets of the program;
- File → Auto and dropped files use it when it has a `<detect>` section (the fields Detect of the dialog), and name the format as `Description (My definitions)`;
- it is there wherever the program runs: from GitHub Pages, from another server, or from disk, where the presets cannot be fetched.

Keeping other settings under a description that the list already has replaces that definition, after a question. **Remove** takes the definition chosen
in the list out of it, after a question too; its settings stay in the dialog. The list holds up to 100 definitions.

The browser keeps the list on this computer, for the address that the program runs from (localStorage, key `yappari.mydefs`: `{ "version": 1, "list": [ … ] }`,
each entry holding the settings that the XML of the definition holds). Another browser, another computer or the same program at another address has a list of
its own, a private window forgets it when it closes, and clearing the data of the site deletes it. No project and no settings file holds it. So keep the XML file as
well: Save definition makes it, and on another computer Load definition and then Keep in My definitions put it in the list there.

A list of another `version`, or one that is damaged, is emptied, and an entry that is not a valid definition of version 3 is removed. The Log says so and names
the definition: load its XML file again and keep it anew.


## Detection rules

`<detect>` makes a definition usable by File → Auto. It may appear in table and specialized definitions.

```xml
<impedanceFormat version="3">
  <description>A temperature series export</description>
  <detect priority="50">
    <fileName>*.dat</fileName>
    <fileName>*.txt</fileName>
    <contains>Temp /K before measurement : </contains>
    <matches>(?i)^frequency /Hz</matches>
    <excludes>ZPLOT</excludes>
  </detect>
  ...
</impedanceFormat>
```

| Element | Meaning |
|---|---|
| `priority` | Integer, default 0. Matching definitions are tried from the highest priority; ties go to the one with more rules, then to one of My definitions before a preset |
| `<fileName>` | Glob on the file name (`*`, `?`, case-insensitive). If any are given, one must match. In the dialog *Custom format, xml*, one pattern per line; a space is part of the pattern |
| `<contains>` | Literal text (spaces significant); every one must occur |
| `<matches>` | JavaScript regular expression, multiline (`^`/`$` per line); every one must match. Prefix `(?i)` to ignore case. Escape `<` as `&lt;` |
| `<excludes>` | Literal text that must not occur |

At least one `fileName`, `contains` or `matches` rule is required. Text rules look at the first 64 kB, with line
endings normalized to `\n`. If a matching definition fails to read the file, Auto reports it and tries the next
candidate, then the built-in recognisers. Use specific text rules: a definition with only a broad file-name rule
will be tried on every file with that extension. In the dialog, the Detect fields hold one rule per line; Preview
data reports whether the rules match the chosen file.

Bundled priorities: the SP2M layouts use 50 (their header text is very specific), vendor layouts 20, ZView 10.
