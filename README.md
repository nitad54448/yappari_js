# Yappari JS

*Yet Another Program for Analysis and Research in Impedance*, browser version of
[Yappari 5.1](https://nitad54448.github.io/yappari-5-1/) (LabVIEW) by Nita Dragoe, Université Paris-Saclay, ICMMO.
One equivalent circuit is fitted to one or to thousands of impedance spectra ([how many](#sizes-and-limits)); the distribution of relaxation
times (DRT), the Z-HIT check and a Kramers–Kronig test (Lin-KK) complete the analysis.

Open the [program](https://nitad54448.github.io/yappari_js/index.html) in Chrome, Edge or Firefox;  no installation, and nothing is uploaded, all computations run in your browser. Settings, the last circuit with its limits, the element start values and the layout (tabs, side panel width) are remembered by the browser (localStorage).

**Contents**

1. [Quick start](#1-quick-start)
2. [The window](#2-the-window)
3. [Reading data](#3-reading-data), [Units](#units)
4. [Building the circuit](#4-building-the-circuit)
5. [Circuit elements and equations](#5-circuit-elements-and-equations)
6. [Fitting](#6-fitting)
7. [Global fit](#7-global-fit)
8. [Spectra](#8-spectra)
9. [Distribution of relaxation times (DRT)](#9-distribution-of-relaxation-times-drt)
10. [Z-HIT](#10-z-hit)
11. [Kramers–Kronig test](#11-kramerskronig-test)
12. [Data operations](#12-data-operations)
13. [Saving](#13-saving), [What a project holds](#what-a-project-holds), [Sizes and limits](#sizes-and-limits)
14. [History, undo and the Log](#14-history-undo-and-the-log)
15. [Settings reference](#15-settings-reference)
16. [Command line](#16-command-line)
17. [Mouse and keyboard](#17-mouse-and-keyboard)
18. [Files of the program, tests](#18-files-of-the-program-tests)
19. [Differences from Yappari 5.1](#19-differences-from-yappari-51-labview)
20. [Citing](#20-citing)
21. [Catalogue model search](#21-catalogue-model-search)

---

## 1. Quick start

1. **Read data**: *File → Auto: detect the format*, a specific format in *File*, or simply drop files on the window. To try the program,
   *File → Load the demo* (or type `demo` in the command line): 24 simulated spectra of an anode-supported solid
   oxide fuel cell from 650 to 880 °C, with their circuit `R(RQ)(RQ)GWs` and, in each dataset, the values that made
   it. The circuit is of the kind the Karlsruhe group of E. Ivers-Tiffée uses for such cells (A. Leonide, V. Sonn,
   A. Weber, E. Ivers-Tiffée, *J. Electrochem. Soc.* 155 (2008) B36): ohmic resistance R0; two R‖Q of the anode, near
   20 kHz and 2.5 kHz at 800 °C; a Gerischer element of the cathode, near 150 Hz; a short finite Warburg for gas
   diffusion in the anode substrate, near 4 Hz. The values are typical ones chosen for the demo, not those of the
   paper, and the lead inductance is left out. The resistances follow Arrhenius laws, so the arcs shrink and move up
   in frequency as the temperature rises; 0.3 % noise is added. Fit them to see how well the values come back, or open
   the DRT tab and run *Search λ…* (it suggests about 0.03) to see the four processes; at the default λ = 0.001 the
   noise splits them into extra peaks. When datasets of your own use another circuit, the demo asks first; Undo
   brings the circuit back.
2. **Build the circuit** in the **Model** tab: click elements of the palette, pick a template, or type a circuit
   code such as `R(RQ)(RQ)` and press *Apply*.
3. **Select a dataset** in the side panel (**Datasets** tab).
4. **Set start values** in the **Parameters** tab: type a value or turn the mouse wheel over it. Tick the
   parameters to fit.
5. **Fit**: *Fit* in the top bar (or F9 from anywhere).
6. **Many spectra**: once one dataset fits well, *Parameters → Copy these values to: All datasets*, select all
   datasets (Ctrl+A in the list) and press *Fit*: they are fitted in parallel, each from its own start
   values. Switch the mode to **Global** to fit them together with shared parameters.
7. **Save**: *Save project* (File menu, Ctrl+S), *Save parameters of selected*, *Save data of selected…* (Data menu), or *Report of selected datasets* (Analysis menu).

---

## 2. The window

```
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│ Spectra  Model  DRT  Log  About                   File▾ Data▾ Analysis▾ │ ⚙ Settings  Dark │
├───────────────────────────────────────────────────────────────┬──────────────────────────┤
│ plot toolbar (views, Autoscale, Save PNG, Show …)             ┃ Datasets │Parameters│ Fit │
│                                                               ┃                          │
│                     workspace of the tab                      ┃   content of the side    │
│                                                               ┃   tab                    │
│                                                               ┃                          │
├───────────────────────────────────────────────────────────────┴──────────────────────────┤
│ ? › command line                     status message                      progress (fits) │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

**Top tabs (workspaces)**

| Tab | Content |
|---|---|
| **Spectra** | The impedance spectra of the selected datasets. The plot type is chosen in the toolbar: Nyquist, Zr, Zi, \|Z\| and θ (Bode), −Zi and M″ (electric modulus), ε′ and σ′ (permittivity and conductivity), 3D. |
| **Model** | Circuit code, element palette, templates, circuit drawing, table of element equations. |
| **DRT** | Distribution of relaxation times, rebuilt spectrum, residuals and peak table, one view at a time. |
| **Log** | Every action and message, also those about [units](#units), with *Restore before* buttons (see [History](#14-history-undo-and-the-log)). |
| **About** | Short help, mouse and keys, citation. |
| **⚙ Settings** | Fit, data files, simulation and plot settings; parameter limits and *shared* flags; start values of new elements; settings file. |

The moon/sun button at the top right toggles dark and light mode; the first choice follows the system setting.

All colours, fonts and sizes come from the variables at the top of `style.css`: the page, the plots (dataset colours
`--series-1…`, contributions `--part-1…`, DRT `--drt-…`, font sizes, marker size, line width), the circuit drawing and the
report, which always uses the light values. The dark theme is one block that overrides some of them. Colours read by
the plots must be plain values (#hex, rgb(), rgba()).

**Menus** (header, left of Settings)

| Menu | Items |
|---|---|
| **File** | Read: Auto (detect the format) · **separator** · 3 columns · Table with column headers · ZView · **separator** · BioLogic MPT · Gamry DTA · VersaStudio .par · Custom format, xml. Open project · Save project · **separator** · Load the demo (24 SOFC spectra and their circuit). |
| **Data** | Undo the last command. Mask points in the current view · Unmask selected datasets · Delete points in the current view · Delete selected datasets. Normalize, or set the unit of Z · Negate Zi. Add random noise · Spline to a log frequency grid · Smooth (Savitzky–Golay) · Average selected datasets. Save parameters of selected · Save data of selected · **separator** · Simulate spectrum. |
| **Analysis** | Report of selected datasets · **separator** · Show / Save the DRT of selected datasets · DRT λ search. Z-HIT of selected datasets · Kramers–Kronig test of selected datasets. Label a frequency on the Nyquist plot · Clear Nyquist labels. Search models · Help. |

Items that cannot run in the current situation are greyed out, and their tooltip says why: no data loaded, no dataset
selected, no circuit, no masked points to unmask, no labels to clear, nothing to undo, a fit running, and so on. The
*Fit*, *Copy these values to*, *Save PNG* and DRT buttons, and the commands of the plot *Options* menu, follow the
same rules. The command line and the keyboard shortcuts still run the commands, which then say in the status line why not.

**Side panel**

| Tab | Content |
|---|---|
| **Datasets** | All datasets, newest on top. Colour square = plot colour; after the name the unit of Z when it is not Ω, and ×k for a correction factor (point at the name to see where the unit comes from); mark on the right = fit status (green circle converged; amber triangle iteration limit, stalled, singular system or all fitted parameters at their limits; red square failed). Selected datasets are tinted blue. |
| **Parameters** | Values of the dataset shown (the first selected one, or the one browsed to with ← →): name, value, unit (it follows the unit of Z of that dataset), standard error (%), fit tick box (a dash when the selected datasets disagree; the tooltip gives the count, a click fits the parameter in all; in Global mode a padlock before it shows shared or local). Below: χ²w, χ²red, R², weights, fit status. At the bottom, with two datasets or more: *Copy these values to All datasets / Selected datasets*. The arrows ← → right of the dataset name (cut with … when it is long; the whole name shows on hover) show the previous or next dataset: with several datasets selected they cycle through those, and the selection is kept; with one selected they select the previous or next dataset of the list. |
| **Fit options** | What will be fitted (number of selected datasets, circuit), mode **Individual** or **Global**, method, weights, max iterations, min χ² step (relative tolerance) and *Stop*. The **Fit** button is in the top bar, immediately left of Settings. All four fit settings stay synchronized with Settings. |

Drag the **left edge of the side panel** to resize it (arrow keys when it has the focus; double-click resets).
The **?** at the bottom left lists the commands of the command line. The progress bar appears in the status bar
only while a job runs.

---

## 3. Reading data

All formats are in *File*. Several files can be chosen at once; their number has no fixed limit (see [Sizes and limits](#sizes-and-limits)). The file dialog shows the usual types of data files
(`.txt`, `.csv`, `.tsv`, `.tab`, `.dat`, `.data`, `.asc`, `.prn`, `.lvm`, `.z`, `.mpt`, `.dta`, `.par`; for *Auto* also
`.xml` definitions and `.json` projects), not documents or programs (pdf, doc, exe …). For a data file with another
extension, or none, choose *All files* in the dialog or drop the file on the window. *Custom format* shows all files.

* **Auto: detect the format** (also used for dropped files): each file is matched against the `<detect>` rules of the
  presets in `config/definitions/` (highest priority first), then against the built-in recognisers (VersaStudio,
  Gamry DTA, BioLogic MPT, ZView, MFLI CSV, Yappari JS Save data), then read as a table with column headers or as
  blocks of three numbers. The status bar names the format used and the unit of Z. A preset that matches but cannot read the file
  is reported and the next candidate is tried. When `index.html` is opened from disk (`file://`) the presets cannot
  be fetched and only the built-in recognisers are used.

Each spectrum becomes a **dataset** holding the frequency f (Hz), Zr and Zi (Zi negative for capacitive behaviour) and the
unit of Z: Ω, Ω·cm² or Ω·cm, read from the file, or Ω when the file names none (see [Units](#units)).

Data files are text files. UTF-8, UTF-16 (*Unicode text* of Excel or Notepad) and the older one-byte code of Windows (µ, ², ° in files of
instrument programs) are decoded automatically. Excel workbooks (`.xlsx`, `.xls`) are not read: in Excel, save the sheet as *CSV UTF-8* or as
*Unicode text*; its plain *CSV* loses the sign Ω. Rows without a frequency above 0, or with a missing or non-numeric value, are skipped and
reported, and so are the points that a LabOne file still gives as `nan`. A line of text between two rows (a remark) does not end a
sweep. In a table without headings, this holds when the frequencies go on behind it in the same steps; otherwise another dataset starts there, and
a row that stands alone between two such lines is left out, with a message. Numbers under headings that name something else than f, Zr and Zi,
such as a table of the admittance or of the DRT below the spectrum, are left out and reported; only *3 columns* reads them, as it takes the
columns by their position, and a message says so.

**Decimal point or comma.** The sign that a table uses is found from all its numbers: `1,5` means 1.5 where the comma is the decimal sign, and
`1,234.5` means 1234.5 where it groups the thousands. When no number tells which of the two it is (`1,000`), the comma counts as a decimal
comma, or as a sign for thousands where commas also separate the columns, and a message says so.

* **3 columns**: f, Zr, Zi, taken by their position, one dataset per file. The separator is detected or set in *Settings → Data files*. From the
  headings above the numbers come only the units (Hz and Ω when they or a line of units give none), and the sign when the third one is −Zi (`-Zi`,
  `-Z''`, `-Im(Z)`). A message quotes headings that name something else than f, Zr and Zi. Files of *Save data*, *Save DRT*, ZView and LabOne say
  themselves what their columns hold: they are read as *Auto* reads them, with all their datasets.
* **Table with column headers**: any text table whose header names a frequency, a real and an imaginary column
  (`frequency, realz, imagz`, `freq/Hz, Re(Z)/Ohm, -Im(Z)/Ohm`, `Freq, Zreal, Zimag`, `Z' (kOhm cm2)`, `-Z''` …): EC-Lab,
  Gamry and similar exports. The words for frequency, real and imaginary part, modulus and phase are also recognised in French, German,
  Spanish and Italian (`Partie réelle`, `Betrag`, `Fase` …). The units are those of the headings or of the line of units under or above them, see
  [Units](#units). When the headings do not name f, Zr and Zi, *Auto* takes the first three columns for them and a message says so; when they
  name another quantity (an admittance, a potential, a current, log f, 1/f, √f), the file is refused with the reason. Further columns:
  * **−Zi**: a column headed `-Zi`, `-Im(Z)`, `-Z''` or `Imaginary part -Z''` is negated (typographic signs such as `−Z″` count as `-Z''`). R and
    MATLAB change such a heading to `X.Zi` or `x_Zi`, and the sign is lost: a message then asks to check the sign of Zi.
  * **|Z| and phase**: without real and imaginary columns, a modulus and a phase (`|Z|`, `Zmod` …; `Phase`, `Zphz`, `θ` …, in degrees unless the
    heading says rad; LabOne's `phasez` is in radians) are converted.
  * **Standard deviations** are read when their heading names the part (`sigma_Zr`, `stddev_Zi`, `SD Zr`, `u(Zr)`, `Standard deviation of Re(Z)`),
    and also multiples of them (`2*sigma_Zr`, `Zr (2 SD)`, `3σ Zr`), which are divided by their factor. Not read are those in %, columns called only
    *deviation*, *error* or *residual*, and a conductivity σ (`sigma_re_S_m`).
  * **Calculated values** (a model, a fit, a simulation, a Kramers–Kronig test) are taken for Zr and Zi only when the file has no others, and a
    message says so.
  * **Masked points**: a `masked` column (1 = masked) or a `left_out` column (true = masked).
  * **Several sweeps** under one header become one dataset each. A `chunk` column (Zurich Instruments LabOne) separates them by its value; without
    one, a frequency that comes back (one already met in the current sweep, not just repeated on the next row) starts another dataset. Blocks
    written by *Save data* are never split; they are read back with names, units, σ, normalization and masked points.
  * **Columns without a heading**, such as the row numbers that pandas and R write in front, are not read and do no harm.

  With spaces between the columns, a unit in brackets stays with its heading (`Freq (kHz) Z' (kOhm) Z'' (kOhm)`). Fields in double quotes may hold
  the separator (`"1,000.5"`).
* **MFLI CSV preset** (`MFLI_csv.xml`, through Custom format, xml) (Zurich Instruments LabOne sweeper export, `;` or `,`): one line per field and sweep,
  `chunk;timestamp;size;fieldname;values…`. Each chunk is a dataset (`name_0`, `name_1` …); f comes from the
  `frequency` line (or `grid`), Z from `realz` and `imagz` (or `absz` and `phasez`, the phase in radians); points
  still `nan` are skipped and reported. The format fixes the units: Hz, Ω and radians (a unit behind the name of the phase counts before: `phasez (deg)`). Standard deviations (`realzstddev`, `imagzstddev`, `abszstddev`) are kept for weighting.
* **ZView .z / .txt** (also available as the `MFLI_ZView.xml` custom preset): f, Z′ and Z″ from columns 1, 5 and 6; each block of numbers is a dataset.
  Hz and Ω, unless the headings or a line of units name other units (the `Z'(a)` and `Z''(b)` of ZView name
  none). A file that ZView did not write is read as *Auto* reads it,
  except a table without headings and with six columns or more, which is taken for the layout of ZView (columns 1, 5 and 6).
* **BioLogic MPT**: EC-Lab ASCII text exports, not binary `.mpr` files. Reads the declared header-line count
  when present and resolves impedance columns by heading, including conversion of `-Im(Z)` to Zi,
  and their units (`freq/Hz`, `Re(Z)/Ohm`). A `cycle number`
  column separates cycles into datasets; without it, each recognized impedance table becomes one dataset.
  Empty or invalid numerical rows are skipped and reported. This imports impedance arrays, not all EC-Lab metadata.
* **Gamry DTA**: tab-delimited text containing `ZCURVE TABLE` (or numbered `ZCURVE` sections).
  Resolves frequency, real and imaginary impedance by their column headings, their units from the units row (`Hz`, `ohm`), and imports
  multiple impedance sections as separate datasets. Non-impedance tables are ignored. Files without an impedance
  section are rejected; numerical data is not guessed by column position.
* **VersaStudio .par**: each `<Segment>` with frequency and impedance (or E and I) columns. Hz and Ω are fixed by the format; Z = E/I from V and A,
  unless the headings say mV or mA.
* **SP2M formats**: the CSV files of two impedance setups of the SP2M laboratory, read by *Auto* (or *Custom format,
  xml* with their preset). Frequency, Zr and Zi are taken by column heading, with the unit in it (`z_re_ohm`), and σ from `sd_re_ohm`, `sd_im_ohm` or
  half of `u_z_re_ohm_k2`, `u_z_im_ohm_k2`; the other columns are not read.
  In the dataset names below, `file` is the file name without its extension.
  * **HP 4192A workbench CSV** (preset `SP2M_HP4192a.xml`), written by the `hp4192a-workbench` program: `# header:`
    and `# footer:` JSON lines, then the headings `index,outer_index,inner_index,frequency_hz,bias_v,…,z_re_ohm,z_im_ohm,…`
    and one row per point. Recognised from `"softwareName":"hp4192a-workbench"` and the heading line. One dataset per
    frequency sweep (`outer_index`), named by its bias (`bias_v`):

    | Measurement | Datasets |
    |---|---|
    | Frequency sweep, bias off | one: `file` |
    | Frequency sweep at a fixed bias | one: `file_1.5V` |
    | Frequency sweep inside a bias sweep | one per bias: `file_0V`, `file_1.5V`, `file_3V` |
    | Frequency sweep inside a level sweep | one per level: `file_0`, `file_1` … (or `file_1.5V`, `file_1.5V_1` … at a fixed bias) |

  * **Z-MFLI-HT4 workstation CSV points** (preset `SP2M_ZHT_Mfli.xml`), saved with *CSV points* on the Data page of
    the MFIA impedance workstation (Z_MFLI_HT4, MFIA with Lake Shore temperature control): the headings
    `run,seq,spectrum,label,step,repeat,measurement,point,…,f_Hz,Z_re_ohm,Z_im_ohm,…,left_out,…` and one row per
    point. Recognised from the heading line. One dataset per spectrum (`spectrum`), named `file_<label>`: the
    workstation writes in `label` the mean temperature measured during the spectrum (to 0.1 K) when there is one,
    the bias (`0V` with the bias off), and the measurement step (`m1`, `m2`) when the plan has several. Points left
    out by the workstation's revision in force (`left_out` true) are read as masked points.

    | Measurement | Datasets |
    |---|---|
    | Setpoints 200 and 220 K, bias list 0 and 1.5 V | `file_200.0K_0V`, `file_200.0K_1.5V`, `file_220.0K_0V` … |
    | Temperature ramp, bias off | `file_250.2K_0V`, `file_260.4K_0V` … |
    | Three spectra at a steady temperature, bias off | `file_294.2K_0V`, `file_294.2K_0V_1`, `file_294.2K_0V_2` |
    | Two measurement steps at 300 K, 1 V | `file_300.0K_1V_m1`, `file_300.0K_1V_m2` |
    | No temperature controller, bias list | `file_0V`, `file_1.5V` … |

  In both, a name met a second time gets the dataset number added (`_1`, `_2` …). The presets and their options are
  described in `config/definitions/README.md`.
* **Custom format, xml** (Yappari JS 1.5 and later): select a filename from
  `config/definitions/index.json`, load a definition, or edit the fields. Definitions use the
  application-native XML format (versions 1 to 3). Version 2 adds specialized file layouts; version 3 adds
  `<detect>` rules for *Auto* and the Gamry, BioLogic, VersaStudio and column-header layouts. The dialog supports single datasets,
  repeated literal headers, blank-line blocks, full or truncated labels, end markers, line skipping,
  Cartesian/polar impedance, units (any unit of the table in [Units](#units)), imaginary sign reversal, explicit delimiters and decimal
  separators, comments, missing values and invalid-row policies. With the column-header layout, rows can be
  split into datasets by the value of a column and named after another column plus a suffix (`<groupBy>`), as
  the two SP2M presets do (see *SP2M formats* above). Preview data before importing it.
  The units of the definition count; without any, Hz, Ω and degrees. When the headings of the file, or the text above the numbers, say otherwise,
  a message says so.
  Save definition downloads XML version 3. LabVIEW XML, INI and JSON definitions of Yappari 5.1 are no longer read.

  Presets require HTTP(S) hosting (including GitHub Pages). Add your XML to `config/definitions/` and
  its filename to the `definitions` array in `index.json`; no Actions or build step is needed.
  The filename list is refreshed whenever the dialog opens, and the selected XML is fetched when chosen.
  See `config/definitions/README.md` for the schema and supported options.

* **Yappari JS export preset** (`Yappari_JS.xml`): reads files produced by Save data. Choose
  **Impedance to load**: Measured Zr, Zi; Model Zr, Zi; or Measured if present, otherwise model.
  Columns are found by heading for each dataset, so optional uncertainty columns do not shift the selection.
  Explicit measured/model choices report an error if that pair is missing in any dataset; they do not silently
  substitute the other pair. Dataset names, units, normalization and masks are restored; headings that do not name the unit of Z are an error. Measured uncertainties are
  retained for measured data only; they are not assigned to model data. DRT sections are excluded.

### Units

The program calculates with f in Hz and Z in one of three units: **Ω**, **Ω·cm²** (impedance times area) or **Ω·cm** (resistivity).
Every dataset has its own unit of Z, which holds for its standard deviations, its parameters, its DRT and the files written from it.
The rules are the same for every format:

1. **A unit that the file clearly names is read**, with its prefix and its area or length (`kΩ`, `mΩ·cm²`, `Ω·m`).
2. **Where no unit is clearly named, Z counts as Ω**, f as Hz and a phase as degrees.
3. **The program never guesses.** When a unit is missing, contradictory or unreadable, a message says so. It is kept in the Log, with the name
   of the file and of the column. The status bar has room for the last message of a reading only; when there were several, it first says how many:
   look at the Log then. The manual lists
   [the messages, and what to do](https://nitad54448.github.io/yappari_js/help.html#unit-messages).
4. **Files written by Yappari JS always name their units** and are read back with them; a project keeps the unit of every dataset.
5. **The unit can be corrected at any time** with *Data → Normalize, or set the unit of Z…* (see [Data operations](#12-data-operations)).

| Quantity | Names in files | Converted to |
|---|---|---|
| impedance | `Ohm`, `ohms`, `Ω`, `Ом`, `V/A`, `V A-1`, `mV/mA` | Ω |
| impedance × area | the same with cm², m², dm², mm², µm² or nm², in front or behind: `Ohm.cm2`, `Ohm cm^2`, `Ω·cm²`, `Ohm*cm2`, `ohm-cm2`, `ohm_cm2`, `cm2 Ohm`, `V cm2/A`, `Ohm.m2`, `Ohm qcm`, `Ohm cmsq`, `Ohm cm carré` | Ω·cm² (1 Ω·m² = 10 000 Ω·cm², 1 Ω·mm² = 0.01 Ω·cm²) |
| resistivity | the same with cm, m, dm, mm, µm or nm: `Ohm.cm`, `Ω·m`, `Ohm-m` | Ω·cm (1 Ω·m = 100 Ω·cm, 1 Ω·mm = 0.1 Ω·cm) |
| frequency | `Hz`, `hertz`, `Гц`, `1/s`, `s^-1`, `cps`, `c/s`, `cycles/s`, `cycles per second` | Hz |
| angular frequency | `rad/s`, `rad s-1`, `radians per second`; also `1/s` or no unit when the column is named omega, ω, angular or circular frequency, Kreisfrequenz, Winkelfrequenz, pulsation or fréquence angulaire (also in Spanish and Italian) | Hz (divided by 2π) |
| phase | `deg`, `°`, `degrees`, `Grad` (German for degree), `rad`, `radians`; also in French, Italian, Spanish and Portuguese (`degrés`, `gradi`, `grados`, `graus`, `radianti`, `radianes`) | Zr = \|Z\| cos θ, Zi = \|Z\| sin θ |

Prefixes are T, G, M, k (or K), m, µ (or u), n and p, or the words (`kiloohm`, `megohm`). Capitals count: **M is mega, m is milli**, so
`MOHM` is MΩ and `mhz` is mHz; a message says so (`mohm` is mΩ without a message). The word Omega is read as Ω where a unit stands (`kOmega cm2`).

**Units that are not used.** A message names them, and the values count as Ω: `Ohm/cm2`, `Ohm per cm2`, `Ohm/sq`, `m-ohm` (mΩ or Ω·m), an area or a
length in units other than those above (`Ohm in2`, `Ohm km`), units of other quantities (S, V, %, a.u.) and powers of ten, which can be understood
in two ways (`Zr (10^3 Ohm)`, `Zr/1000`, `Zr/Ohm (x1000)`).

A unit stands in the **column headings** (`Zr (kOhm)`, `Zr [kOhm]`, `Zr/kOhm`, `Zr, kOhm`, `Zr = kOhm`, `Zr kOhm`, `Zr in kOhm`,
`z_re_kohm`) or on a **line of units** just under or just above them, one field for each column:

```
freq/Hz,Zr/Ohm.cm2,Zi/Ohm.cm2          Frequency   Zreal      Zimag
100000,0.0121,-0.0034                  kHz         mOhm cm2   mOhm cm2
10000,0.0187,-0.0102                   100         12.1       -3.4
                                       10          18.7       -10.2
```

If single spaces separate the columns, use names of one word, with the unit in brackets or after a slash: `Zr (kOhm)` or `Zr/kOhm`, not
`Z real (kOhm)`. With two spaces or more between the headings, their names may have several words. In a comma-separated file, a heading that holds a comma needs double quotes. Write `Ohm`, or save the file as UTF-8: the older
one-byte code of Windows has no Ω and writes `?` or `O` instead. Yappari JS then reports an unknown unit; it does not read `?` or `O` as Ω.

A unit in the text above the columns is never used, as that text may be about something else. A message quotes it when the headings give no unit, or
when it names an area or a length that the headings do not (Ω·cm² in the text, Ω in the headings).

| The file has | What is read |
|---|---|
| a unit in the heading and on the line of units | the line of units; a message when the two differ. Where the line has none, the heading counts. |
| a unit for only one of Zr and Zi | it holds for both, with a message |
| on the line of units, a unit for only one of Zr and Zi | it holds for both, even when the heading of the other one gives another unit, with a message. Exception: when the two headings give two different units, the column without a unit on the line keeps the unit of its heading. |
| Zr and Zi with two prefixes (kΩ and Ω) | each part is converted with its own |
| Zr and Zi in two quantities (Ω·cm² and Ω) | Ω, each part with its own prefix; a message gives the prefixes used |
| standard deviations | σ has the unit of its own heading. Without one it takes the unit of the other σ, and without that the unit of Z (a message says so when this is not Ω). In %, in V, or in Ω beside Z in Ω·cm² they are left out, with a message. An expanded uncertainty U is divided by its coverage factor: `u_Zr_k2` and `U(Zr) (k=2)` by 2. Without this factor, `U(Zr)` is left out, with a message. |
| \|Z\| and phase | used without Zr and Zi. Beside them, \|Z\| is compared with Zr and Zi: a constant ratio other than 1 means that a unit is wrong, and a message gives it. |
| a phase without a unit | degrees (radians for LabOne), and the message of the reading says so; another message warns you when the values look like the other unit |
| Zr (or \|Z\|) twice, in two units | the first of the columns, or the one in the unit of Zi when the first is in another unit; a message names the column read |
| several columns of a frequency | the one named just f or frequency (`Frequency (Hz)`, not `Sampling frequency (Hz)`); when there is none, the first one that is not a start, end or set value of the sweep (`ActFreq`, not `StartFreq`), with a message |
| other quantities (E, I, Y, C, ε, M, log f, 1/f, √f) | *Auto*, *Table with column headers* and *ZView* never read them as Z or f; a file that has nothing else is refused, with the reason. *3 columns* and a custom table take the columns by their position, and a message quotes the headings that name something else. |

**Where the unit is shown**: in the message after reading, after the name in the Datasets panel (nothing for Ω), on the axes, next to the
parameters and their limits, in the circuit drawing, the DRT peaks table and the report. Point at the name of a dataset to see where its unit comes from: the
file (with the unit named there), the format of the file, a definition, your own choice, or no usable unit in the file. Values are shown
without a prefix (0.0121 Ω·cm²), except in the circuit drawing (12.1 mΩ·cm²). χ² has a unit only with the weights 1/|Z| and 1, and is then shown with it.

**Datasets in different units** can be loaded together; a message says so when they first meet. They are kept apart where a mixture would
be wrong: a global fit with a shared R, C, L, Q or Aw, or with the weight 1 or 1/|Z|, is refused; so is an average; copying parameters, and
typing a value for several datasets, leaves out those in another unit; the plots draw them as plain numbers, with “(mixed units)” on
the axis. The weights 1 and 1/|Z| are allowed when measured σ are used for all of them. Limits and start values are plain numbers, used in
the unit of each dataset. When you type a limit, the program remembers the unit of Z shown next to it; for a dataset in another unit the same number means
something else, and the note under the table of limits names it, as does a fit (see [Methods](#methods)).

### Custom reading: local index.html versus a server

Opening `index.html` by double-click normally uses a `file://` URL. Browsers generally block the automatic
fetches of `config/definitions/index.json` and the XML presets in this mode. Therefore the Preset list may
show **Presets unavailable**, even though the files exist alongside index.html. Editing index.json alone
cannot overcome that browser restriction.

Custom reading still works locally: open File → Custom format, xml → **Load definition…**, select an XML
file explicitly, then use **Preview data…** or **Choose data files…**. You can also enter manual settings,
or select a specialized File layout directly, including Yappari JS and its measured/model choice. Saving
an XML definition downloads a file; it never writes into config/definitions or updates index.json automatically.

For automatic presets, serve the whole application directory over HTTP(S), including GitHub Pages or a
local server. If Python is installed, run `python -m http.server 8000` from that directory and visit
`http://localhost:8000/`. The browser still performs all parsing and calculations locally; selected measurement
files are not uploaded to the static server. After publishing updates, hard-refresh to avoid old cached scripts.


* **Open project**: a `.json` project written by *Save project* (also opens when dropped), one at a time. It replaces the datasets, the
  circuit, the settings and the start values of new elements (Undo brings them back). The Log saved with it is
  shown in the Log tab, with its dates, and the Log kept for the project continues from it. A project saved by version 1.77 or earlier
  names no units and is refused. To take over its spectra, open it in version 1.77, which stays at
  [github.com/nitad54448/yappari_js/tree/df1b8be](https://github.com/nitad54448/yappari_js/tree/df1b8be) (*Code → Download ZIP*, unpack the file and
  open its `index.html`), select all datasets, save them with *Data → Save data of selected…*, read that file here, and set the unit where it is
  not Ω. The circuit and the parameters do not come with it: copy the code of the circuit, and keep the values with *Data → Save parameters of
  selected*.
* **Dropped files** are read as with *File → Auto*. Drop an XML definition together with data files to read them
  with it instead.

The example files in `files/` cover most formats; `files/type_VersaStudio.par` is a real VersaStudio file. `files/Lai_1-14.txt` shows a unit in
doubt: its values are in Ω·cm², but only a comment says so, not the headings. They are read as Ω, the Log quotes the comment, and
*Data → Normalize, or set the unit of Z…* with the unit Ω·cm² corrects it.

---

## 4. Building the circuit

### Circuit description code

Boukamp's code. Elements written next to each other are in **series**; `( )` puts its content in **parallel**;
`[ ]` puts its content in **series inside a parallel group**:

```
R(RQ)(Q[RW])   =   R1 + (R2 ‖ Q1) + (Q2 ‖ (R3 + W1))
```

Any depth of nesting is allowed. Numbers name the elements (`R1`, `Q2`); missing numbers are added, so the code
shown is always numbered: `R1(R2Q1)(Q2[R3W1])`. Spaces, commas and dashes are ignored. Editing the circuit keeps
the values of the parameters whose element still exists, and an element that comes back (Undo) gets its old values
back. The text next to *Apply* gives the number of parameters of the applied circuit, or *No circuit*. The code is
checked as it is typed: an error is shown at once (with the circuit still in use), and a valid code that differs from
it is announced as *Not applied yet* with its number of parameters, *Apply* standing out until Enter or a click applies it.

### Drawing editor (Model tab)

1. Click an element or a group in the drawing (a group is selected by clicking its dashed outline). With nothing
   selected, new elements go at the end of the chain.
2. Choose where the next element goes: **In series**, **In parallel** or **Replace**.
3. Click an element of the palette, or pick a **template**.

*Delete* removes the selection, *Undo* (Ctrl+Z) uses the same chronological history as Data → Undo: circuit edits, parameter changes and data operations are undone in order, including their fit statistics. *Clear* empties the circuit, Esc deselects.
*Show contributions* (or `contrib`) colours each part of the series chain in the drawing, with the colours of the
contributions on the plots (see [What is drawn](#what-is-drawn)).
*Show values* (on by default) writes the parameter values of the dataset shown under each element: the focused
dataset, or the first selected one, named at the top left of the drawing. The first parameter of an element is
written as a value with an SI prefix in the unit of that dataset (`1.23 kΩ`, `1.23 kΩ·cm²`, `25 µF·sⁿ⁻¹`), the others as label = value (`n = 0.931`), with four
significant digits. The values follow fits and edits as they happen.

**Templates**: R‖C `(RC)`; Zarc R‖Q `(RQ)`; R and Q in series `RQ`; Randles `R(Q[RW])`, with short `R(Q[RWs])` or
open `R(Q[RWo])` Warburg; two Zarcs `(RQ)(RQ)`; Rs + two or three Zarcs `R(RQ)(RQ)`, `R(RQ)(RQ)(RQ)`;
`(Q[R(RQ)])`; leads L + R `LR`; R‖L `(RL)`; R‖W `(RW)`; R + Gerischer `RG`; three RC in series (Voigt)
`(RC)(RC)(RC)`.

### Combination rules

$$Z_\text{series} = \sum_i Z_i \qquad\qquad \frac{1}{Z_\text{parallel}} = \sum_i \frac{1}{Z_i}$$

with ω = 2πf and j² = −1. Zr = Re Z, Zi = Im Z.

---

## 5. Circuit elements and equations

| Code | Element | Impedance | Parameters (element 1) | Default, limits |
|---|---|---|---|---|
| R | Resistor | $Z = R$ | `R1` (Ω) | 100; 10⁻⁷ – 10¹⁰ |
| C | Capacitor | $Z = \dfrac{1}{j\omega C}$ | `C1` (F) | from the data (10⁻⁹ without data); 10⁻¹⁴ – 10⁵ |
| L | Inductor | $Z = j\omega L$ | `L1` (H) | from the data (10⁻⁶ without data); 10⁻¹⁰ – 10⁸ |
| Q | Constant phase element | $Z = \dfrac{1}{Q\,(j\omega)^{n}}$ | `Q1` (F·sⁿ⁻¹), `Q1_n` | Q from the data (10⁻⁹ without data), 10⁻¹⁴ – 10⁵; n = 1 (fitted by default), 0 – 1.2 |
| W | Warburg, semi-infinite | $Z = \dfrac{A_w}{\sqrt{\omega}}\,(1 - j)$ | `W1` = A_w (Ω·s^−½) | 100; 10⁻⁶ – 10¹⁰ |
| Wo | Warburg open (finite length, reflective) | $Z = \dfrac{A_w}{\sqrt{j\omega}}\,\coth\!\left(B\sqrt{j\omega}\right)$ | `Wo1_A`, `Wo1_B` (s^½) | A 100, 10⁻⁶ – 10¹⁰; B 1, 10⁻⁴ – 10³ |
| Ws | Warburg short (finite length, transmissive) | $Z = \dfrac{A_w}{\sqrt{j\omega}}\,\tanh\!\left(B\sqrt{j\omega}\right)$ | `Ws1_A`, `Ws1_B` (s^½) | A 100, 10⁻⁶ – 10¹⁰; B 1, 10⁻⁴ – 10³ |
| G | Gerischer | $Z = \dfrac{R}{\sqrt{1 + j\omega\tau}}$ | `G1_R`, `G1_tau` (s) | R 100, 10⁻⁷ – 10¹⁰; τ 10⁻³, 10⁻⁹ – 10⁴ |
| HN | Havriliak–Negami | $Z = \dfrac{R}{\left(1 + (j\omega\tau)^{\alpha}\right)^{\beta}}$ | `HN1_R`, `HN1_tau`, `HN1_a`, `HN1_b` | R 100, 10⁻⁷ – 10¹⁰; τ 10⁻³, 10⁻⁹ – 10⁴; α, β = 1 (not fitted by default), 0.01 – 1 |

Remarks:

* **Q** with n = 1 is a capacitor, n = 0.5 a Warburg, n = 0 a resistor. For a Zarc (R‖Q) the equivalent capacitance
  is $C = (R^{1-n} Q)^{1/n}$ and the peak frequency $f_0 = 1/\left(2\pi (RQ)^{1/n}\right)$.
* **W, Wo, Ws** follow Yappari's theory notes. For large B, Wo and Ws tend to W with an A_w larger by √2. At low
  frequency Wo behaves as a capacitor, $Z_{Wo} \to 1/(j\omega C)$ with $C = B/A_w$, and Ws as a resistance,
  $Z_{Ws} \to A_w B$.
* **HN** includes Cole–Cole (β = 1) and Cole–Davidson (α = 1); α = β = 1 is a Debye (R‖C) relaxation with τ = RC.
* The composite elements of the LabVIEW version (Randles variants, M00x) are templates.
* The units of the table are those for Z in Ω. With Z in Ω·cm² or Ω·cm, R and L are in Ω·cm² and H·cm² or Ω·cm and H·cm, C and Q
  per cm² or per cm, and A_w carries the same cm² or cm; n, τ, B, α and β keep their units.
* Default values and limits of new elements can be changed in *Settings → Start values for new elements*. They are plain numbers, used
  in the unit of Z of each dataset.
* **C, Q and L start from the data.** These three span more than fifteen decades between systems (10⁻¹² F of a ceramic,
  10⁻⁵ F of a double layer; 10⁻⁶ H of leads, 10³ H and more of a low-frequency inductive loop, where L ≈ R·τ), and a
  start value that leaves the element invisible in the measured window sends the fit to a wrong minimum. A new C, Q or
  L of a dataset with data therefore starts at the value whose impedance equals the typical |Z| at the middle of the
  frequency range (geometric means): L = |Z|/ω, C = Q = 1/(ω|Z|). A start value typed in *Settings* for that
  element is used instead.

The table *Element equations and parameter names* at the bottom of the Model tab repeats these equations.

---

## 6. Fitting

### Quantity minimised

$$\chi^2_w = \sum_{k=1}^{N} w_k\left[\left(Z_{r,k} - Z^{\text{calc}}_{r,k}\right)^2 + \left(Z_{i,k} - Z^{\text{calc}}_{i,k}\right)^2\right]$$

over the N unmasked frequencies, with the weight (Fit options tab or Settings):

| Weight | $w_k$ | Use |
|---|---|---|
| 1/\|Z\| | $1/\lvert Z_k\rvert$ | Compromise between equal and relative weights (the default before version 1.64) |
| 1/\|Z\|² (default) | $1/\lvert Z_k\rvert^2$ | Relative (proportional) errors, all decades count equally |
| 1 | 1 | Absolute errors, large impedances dominate |
| measured σ | $1/\sigma_{r,k}^2$ and $1/\sigma_{i,k}^2$ for each part | When the file gives standard deviations (option in Settings) |

With modulus weights, every unmasked point must have finite, nonzero |Z|. A zero modulus or a weight outside the numeric range stops the fit with an error instead of silently discarding that point. Mask the affected point, rescale the data when needed, or use equal or valid measured-sigma weights. Fixed models that produce non-finite residuals are also reported as failures.

|Z| is the measured modulus. Measured σ come from the `realzstddev`, `imagzstddev` or `abszstddev` lines of MFLI csv
files and from the columns of standard deviations of a table (`sigma_Zr/Ohm`, `Zr_sd`, `stddev Zi`, `u_z_re_ohm_k2` …), with their own unit (see
[Units](#units)). χ²w and χ²red depend on the unit of Z with the weights 1 and 1/|Z|: compare them only between datasets in one unit.
Points without a σ get the median relative error (σ/|Z|) of the others; with fewer than 3 measured points the usual
weight is used. χ²red is then close to 1 for an adequate model,
and error bars are drawn on the plots, except |Z|, θ.

### Statistics

* Reduced chi-square, with p fitted parameters (real and imaginary parts both counted):

  $$\chi^2_\text{red} = \frac{\chi^2_w}{2N - p}$$

* Coefficient of determination, with the weights of the fit, the real and the imaginary parts each around their own
  weighted mean (so it measures the quantity that was minimised, and a large |Z| at low frequency does not hide a
  poor fit elsewhere):

  $$R^2 = 1 - \frac{\chi^2_w}{\sum_k w_k\left[(Z'_k - \overline{Z'})^2 + (Z''_k - \overline{Z''})^2\right]}$$

* Standard errors, in % of the value:

  $$\mathrm{SE}(p_j) = \frac{100}{\lvert p_j\rvert}\sqrt{\left[\chi^2_\text{red}\,(J^\mathsf{T}J)^{-1}\right]_{jj}}$$

  with J the Jacobian of the weighted residuals at the solution (central differences, one-sided next to a limit).
  Given for every method; a parameter that ends on a limit gets none, but it stays in $J^\mathsf{T}J$ when the data
  determine it, so the errors of the others include what is not known about it (single fits; a global fit holds it
  fixed). With measured σ as weights the factor is $\max(1, \chi^2_\text{red})$: the σ give the scale, and a fit
  worse than they allow widens the errors, never narrows them. A parameter the data do not determine (it has no
  effect, or cannot be told apart from another one, as R1 and R2 in series) gets none, and the errors of the others
  are given with it left out. A fit needs more values (2N) than fitted parameters;
  otherwise it is refused. On simulated spectra with noise matching the weights, these errors agree
  with the scatter of repeated fits. Large errors (tens of %) or strongly correlated parameters usually mean the
  data do not determine that parameter: fix it or simplify the circuit.

### Methods

| Method | Description |
|---|---|
| **TRDL** (default) | Trust-region dogleg with box bounds (dogbox variant). Robust, respects the limits. A parameter on a limit that the Gauss–Newton step would push further out is held there for that step, so the fit does not crawl along the limit. |
| **LMB** | Levenberg–Marquardt with bounds (projection). |
| **LM** | Levenberg–Marquardt without bounds (limits ignored). |
| **NM** | Nelder–Mead simplex with bounds. No derivatives; slower, useful from poor start values. One iteration counts n simplex steps (n fitted parameters), about the model evaluations of one iteration of the other methods. |

Parameters spanning decades (R, C, L, Q, A_w, B, τ) are fitted internally as $x = \ln p$: they stay positive and
values of very different size are handled evenly; the solution is the same. A lower limit of 0 keeps this; with a
negative lower limit the parameter is fitted linearly, scaled by its start value. n, α and β are varied in absolute
steps. Limits are set per parameter in *Settings → Parameter limits for the current circuit*; a value typed outside
them is brought back to the nearest limit. A limit is a plain number, used in the unit of Z of each dataset: 1 means 1 Ω for one and
1 Ω·cm² for another. When you type a limit, the program remembers the unit of Z shown next to it (one unit for the minimum and the maximum: that
of the last change). For a dataset in another unit the same number means something else: the note under the table names such limits, and so does a
fit, in its message and in the Log. Correct the number, or press Enter in its field when it is right for this unit, too.

### Running fits

* **Individual** mode: each selected dataset is fitted on its own, from its own start values, in parallel Web
  Workers (the status bar shows how many). *Stop* ends a running batch at once: the datasets already fitted keep
  their results, the fits still running are abandoned (their workers are replaced) and those datasets keep their
  values. A running global fit is stopped at once and its result discarded (parameters unchanged).
* A worker that stops by itself (in practice out of memory) is replaced by a fresh one, and the fit it was running
  is tried once more there; a fit that stops a worker twice is reported as failed. Fits run in this window only
  when the browser cannot start workers at all, or when they stop before they have started.
* A fit that stops on tiny steps is checked with one Gauss-Newton step; if χ² could still drop noticeably it is
  reported as *stalled, not a minimum* (amber), not as converged.
* Fit flags (the tick boxes) are per dataset and are copied with the values by *Copy these values to …*.
  See [Parameters panel with several datasets](#parameters-panel-with-several-datasets).
* Start values: type them, or turn the mouse wheel over a value (Shift: larger steps, Alt: smaller), or use the
  arrow keys. The model curve follows immediately.
* *Simulate spectrum* (Data menu) creates a dataset from the circuit and the values of the dataset shown, in its unit of Z, over the
  frequency range set in *Settings → Simulation*.

### Parameters panel with several datasets

The panel shows the values of one selected dataset, the first one of the list until ← → are used; *and N more*
next to its name tells how many others are selected. With several datasets selected, ← → cycle through **the
selected datasets only** and keep the selection, so the marks below stay valid while browsing. To work on one
dataset alone, select only that one in the Datasets tab; ← → then step through the whole list. Every change made here applies to **all selected datasets**: a typed value, a mouse-wheel or
arrow-key step, a fit tick, a shared/local padlock. Only a value of R, C, L, Q or A_w is not given to the selected datasets in another unit of
Z, where the same number means something else. One restore point covers the change for all of them.
Changing a fit tick clears the previous fit statistics and standard errors; refit to calculate statistics for the new free-parameter set. Undo restores the earlier flags and statistics.

| What you see | Meaning | A click |
|---|---|---|
| ☑ fit tick | Fitted in every selected dataset | Holds it fixed in all |
| ☐ empty tick, grey name and value | Held fixed in every selected dataset | Fits it in all |
| ▬ amber dash in the tick box | *Mixed*: fitted in some selected datasets only (the tooltip gives the count, e.g. 2 of 5) | Fits it in all |
| 🔒 grey closed padlock (Global mode only) | Shared: one value for all datasets in the global fit | Makes it local |
| 🔓 amber open padlock (Global mode only) | Local: one value per dataset in the global fit | Makes it shared |
| ±x % next to the value | Standard error of the last fit; amber *limit* when the parameter ended on a limit | — |

The padlocks appear only when the Fit options tab is set to **Global**, and are dimmed for parameters held fixed. Shared or
local is a property of the circuit's parameter (the same as the *shared* column of *Settings → Parameter limits*),
not of a dataset. Amber marks what deserves a look: a mixed tick (an individual fit then fits different parameters
in different datasets; a global fit uses the ticks of the dataset shown, see below) or a local parameter in a
global fit.

### End of a fit

Every normal end is reported as `converged`, followed by the rule that stopped it (status bar, Parameters tab, Log):

* `χ² change below the tolerance`: χ² changed by less than the tolerance (Settings, relative) twice in a row;
* `no step lowers χ² further` or `steps below numerical resolution`: the minimum is reached to the precision of the
  computer, the usual end with the very small default tolerance (10⁻¹²);
* `zero gradient`, `simplex collapsed` (Nelder–Mead): the same, seen by other tests.

All are equally good minima. The other ends have an amber dot in the list:

* `converged: …; at a limit: R1`: the fit converged with that parameter on a limit, shown as a warning: the minimum
  lies outside the limits (widen them in *Settings*), or the fit went to a wrong minimum (other start values);
* `iteration limit reached`: the fit did not finish; raise *Maximum iterations* or improve the start values;
* `stopped: … not a minimum` (stalled): see *Running fits*;
* `singular system`: the parameters ticked cannot all be determined by the data; fix one or simplify the circuit;
* `all fitted parameters are at their limits`: check the limits in Settings.

A converged fit can still be a local minimum: compare χ²red after starting from different values.

---

## 7. Global fit

**Fit options tab → Global**, then *Fit* in the top bar (or F9): one fit of all selected datasets with one circuit.
The program starts in the mode chosen last, and a project opens in the one in which it was saved. Each fitted parameter is

* **shared**: one value for all datasets (ticked *shared* in *Settings → Parameter limits*; the default, which is
  the LabVIEW behaviour), or
* **local**: one value per dataset (untick *shared*).

A shared R, C, L, Q or A_w needs one unit of Z in all datasets, and so do the weights 1 and 1/|Z| (unless measured σ are used for all of
them), since the terms of χ² could not be added otherwise: the fit is refused, and the message says what to change.

In Global mode the Parameters panel shows a padlock before each fit tick: closed (grey) = shared, open (amber) = local;
click it to switch (see [Parameters panel with several datasets](#parameters-panel-with-several-datasets)). The fit
ticks of the dataset shown in the Parameters panel decide which parameters are fitted; when the selected datasets disagree (amber
dash in the tick box), a warning names the parameters concerned before the fit starts (Continue or Cancel).

Shared parameters start from the dataset shown in the Parameters panel, local ones from each dataset's own values. The fit is a
Levenberg–Marquardt on the block-arrow normal equations (Schur complement on the shared block), so hundreds of
datasets with local parameters stay cheap. χ²w is the sum over all datasets; χ²red uses $2\sum N - p_\text{total}$.
Bounds are kept as in a single fit, except with method LM: a parameter on a limit is held while the χ² gradient
points outwards, and the steps of the others are projected into the limits. Steps are capped as in a single fit (R, C, Q …
change by at most a factor e³ per iteration), so a poor start cannot send a parameter to 0 or infinity in one jump.
Typical uses: a series of spectra at several temperatures
with a common geometric capacitance, or spectra where a shared n of a CPE is wanted.

Standard errors come from the covariance of all the parameters together, scaled by the pooled χ²red of all
datasets (with measured σ, by max(1, χ²red)). A global fit in which every parameter is local therefore gives the
same values as single fits, but slightly different standard errors: each single fit uses its own χ²red. A parameter
that ends on a limit gets none and is held fixed for the others (a single fit keeps it in JᵀJ, see above). A local parameter that the data of its dataset cannot
determine (it has no effect, or cannot be told apart from another one) gets none either; the other standard errors
are not affected.

---

## 8. Spectra

### Views (Spectra tab)

| View | x | y | Below |
|---|---|---|---|
| **Nyquist** | Zr | −Zi | — |
| **Zr** | f (log) | Zr | Residuals of Zr |
| **Zi** | f (log) | Zi | Residuals of Zi |
| **\|Z\|, θ** | f (log) | \|Z\| (log) | Phase θ = atan2(Zi, Zr), degrees or radians |
| **−Zi, M″** | f (log) | −Zi | M″, imaginary part of the electric modulus |
| **ε′, σ′** | f (log) | ε′ or C′ (log), permittivity or capacitance | σ′ or Y′ (log), conductivity or conductance |
| **3D** | Zr or f | dataset index | −Zi, Zr, Zi, model or differences (View selector) |

Residuals are $Z - Z^\text{calc}$, absolute (unit of Z) or relative (% of |Z|), set in Settings. The Nyquist plot
uses the same scale on both axes unless unticked in Settings; both axes then also share their grid step and power of ten,
so the grid cells are square. A log axis spanning only a few decades is labelled at 1, 2 and 5 × 10ⁿ. *Square* (plot *Options* menu or Settings) makes its frame
and the saved image square, so that with the same scale both axes span the same range. Large selections are thinned out evenly for drawing
(*Datasets drawn at most*, Settings); fits always use all datasets.

**−Zi, M″** compares two weightings of the same data on one frequency axis. The electric modulus is
$M = j\omega C_0 Z$, so $M'' = \omega C_0 Z_r$. For an ideal R‖C both peaks are at $\omega RC = 1$; the height of −Zi is
$R/2$ and that of M″ is $C_0/(2C)$. −Zi therefore shows the most resistive part of a sample (often grain boundaries or
an electrode) and M″ the part with the smallest capacitance (usually the bulk). Peaks at the same frequency point to a
nearly ideal R‖C, peaks apart to a spread of relaxation times or to different regions of the sample. What is
plotted depends on the unit of Z (read from the file, or set with *Data → Normalize*):

| Z | Plotted | Peak of an ideal R‖C |
|---|---|---|
| Ω·cm (resistivity) | $M'' = \omega\varepsilon_0 Z_r$, no unit | $\varepsilon_0/(2C)$, C in F/cm |
| Ω | $M''/C_0 = \omega Z_r$, in F⁻¹ | $1/(2C)$ |
| Ω·cm² | $M''/C_0 = \omega Z_r$, in cm²·F⁻¹ | $1/(2C)$, C in F/cm² |

A resistance in series adds $\omega R$, which rises with the frequency and can hide the peaks of a sample of low
impedance. The M″ plot is for inspection: it adds no information to Zr, and fits use Zr and Zi.

**ε′, σ′** shows the data as a permittivity and a conductivity, both on log axes, without a circuit. An ideal R‖C gives a
flat ε′ (or C′ = C) and a flat σ′ (or Y′ = 1/R). A sample with bulk and grain boundaries gives two steps in ε′: near the
bulk value at high frequency, near the larger grain-boundary value at low frequency; electrode polarization adds a steep
rise at the lowest frequencies. Plateaus of σ′ read as conductivities; the rise at high frequency is often a power law.
What is plotted depends on the unit of Z (read from the file, or set with *Data → Normalize*):

| Z | Above | Below |
|---|---|---|
| Ω·cm (resistivity) | $\varepsilon' = -Z_i/(\omega\varepsilon_0\lvert Z\rvert^2)$, no unit | $\sigma' = Z_r/\lvert Z\rvert^2$, S/cm |
| Ω | $C' = -Z_i/(\omega\lvert Z\rvert^2)$, F | $Y' = Z_r/\lvert Z\rvert^2$, S |
| Ω·cm² | $C'$, F/cm² | $Y'$, S/cm² |

When the selected datasets have different units of Z, each is drawn by its own row of the table, here and in the M″ view, and the axes say
“(mixed units)”.

Log axes cannot show values of 0 or less, for example C′ where the spectrum is inductive (Zi > 0): the toolbar says how
many points are left out, and masking or deleting the points in view does not touch them. C′ is unreliable where the
phase is close to 0: a lead inductance L in series with a resistance R changes it by about −L/R². Stray capacitance and
errors of A and L go straight into ε′. Error bars are the measured σ of Zr and Zi propagated to 1/Z. ε″ is not drawn: it is
$\sigma'/(\omega\varepsilon_0)$, a line of slope −1 as soon as the sample conducts.

The 2D plot toolbar holds, after the plot views, the scale source (**Scale to data**, the default, **Scale to
model** or **Scale to both**), the **Options** menu and **Save PNG**. The Options menu has on/off items, ticked while
on, and the commands of the plot shown; items that do not apply are left out:

| Item | Plots | |
|---|---|---|
| Autoscale | all 2D | on/off, see below |
| Square | Nyquist | on/off, square frame and saved image |
| Plot labels | Nyquist | on/off, on by default: shows the legend with the names of the curves (datasets, fit, contributions); off hides only the names, also in the saved image |
| Contributions | all 2D except ε′, σ′ (none on the phase) | on/off, the same setting as *Show contributions* in the Model tab (see [What is drawn](#what-is-drawn)) |
| Stacked contributions | Nyquist, while contributions are shown | on/off |
| Frequency labels | Nyquist | on/off, on by default: shows the frequencies written at labelled points; off hides them without removing them |
| Click labels a point | Nyquist | on/off, see [Frequency labels](#frequency-labels); starts off in each session |
| Label frequency… | Nyquist | |
| Clear labels | Nyquist, when a selected dataset has labels | |
| Show or hide series… | all 2D | the legend as a list of tick boxes, for the keyboard |

With a scale source, only the chosen source determines the axis limits; all visible curves are still drawn, clipped at the axes.
Model contributions follow the model setting, masked points do not affect scaling, and residual panels
scale to their residual values. If the chosen source has no visible, usable points, the available source is used.
**Autoscale** is on by default: limits follow changes to data, selection, circuit and parameters.
Turn it off to hold the current limits. Zooming or panning turns it off; double-clicking turns it back on.
A scale source chosen while it is off takes effect the next time limits are taken from the data, for example when
Autoscale is enabled again.

With Autoscale off, a view still takes its limits from the data once:

* when it was empty before;
* when every dataset was replaced (a project opened, for example);
* when it is shown again after a time in which Autoscale was on, or no dataset with points was selected. A zoom made in
  the view stays in this case, whatever the scale source, unless the view has other data than when it was last on screen
  (other datasets, or another range of their points; masks do not count), or its upper plot shows no point of data
  chosen after the zoom (for data that C′ cannot show, the lower plot counts). If only the points of the lower plot have
  another range (the residuals after a fit, θ after *Negate Zi*), the zoom stays and the limits of that plot alone are
  taken again.

In a view that holds its limits, a plot that was empty before, without points and curves (the residuals of a first
circuit, for example), takes the vertical limits of its points, and so do the residuals when they change between absolute
and %; the limits of θ are converted when its unit changes. On the Nyquist plot with the same scale on both axes, limits
taken from the data are fitted again when the plot changes size; a zoom keeps its scale and its centre. Zooming a view
without a visible point leaves Autoscale on. The two plots of a view always have the same frequency range.

These choices are shared by the 2D spectrum views and saved with settings. On startup, the scale source always
resets to **Scale to data**; Autoscale keeps its saved setting. The 3D view has a separate **Reset view** button.

### What is drawn

Click a legend entry to hide or show it; double-click the plot to show everything again. This changes only the
drawing: a hidden dataset stays selected, and fits and commands still act on it. To
see the points under the legend of the Nyquist plot, turn off *Plot labels* (plot *Options* menu, on by default, saved
with the settings): the legend goes, the curves stay, and *Show or hide series…* still hides and shows them. The entries
are:

* **Data**: the measured points of each dataset (its legend entry hides only these points).
* **Fit**: the model curves with the current parameters, one legend entry *Fit* for all datasets.
* **Contributions** (Nyquist, Zr, Zi, |Z|, M″; switched on with *Show contributions* in the Model tab, *Contributions* in the
  plot *Options* menu, or `contrib`): the parts of the top-level series chain, dashed, each in its colour, for the
  first plotted dataset. They add up exactly: $Z = \sum_\text{parts} Z_\text{part}$. On the Zr, Zi, −Zi and M″ plots each part
  is drawn as is. On the |Z| plot each part is drawn as its own |Z_k|: these do not add up to |Z| (the parts add as
  complex numbers), but show which part dominates at each frequency; they never set the axis limits. The phase plot has
  none, since the phase of one part alone says nothing about the phase of the whole; nor has ε′, σ′, since parts in series add in Z, not in 1/Z. On the Nyquist plot the model curve takes, at each frequency, the colour of the part with the
  largest |Zi|, and each part is drawn alone, shifted along Zr as if the relaxations were separate (series
  resistances as thick segments on the axis). Because the parts add as complex numbers at the same frequency, these
  shifted arcs do not add up to the model curve where the relaxations overlap. *Stacked contributions* (plot *Options*
  menu, shown while contributions are on, off by default) draws the running sums instead: the series resistances,
  then $Z_1$, $Z_1 + Z_2$, … with the parts taken from the highest characteristic frequency down, each curve in the
  colour of the part it adds. The last sum is the model curve. It changes only the Nyquist plot. The circuit drawing can use the same colours. Hiding a part
  from the legend also takes its colour off the Nyquist model curve; hiding the dataset hides only its points.

* **±10 % band**: while the mouse is on a row of the Parameters tab, or the row has the keyboard focus, the plot
  shown (any 2D plot of the Spectra tab) adds the model curve of the first plotted dataset with that parameter at 0.9
  (dotted) and 1.1 (dashed) times its value, with the region between them faintly filled. They show where, and in
  which direction, the parameter moves the curve, for any circuit, and do not change the axis limits.

Any combination works: data with contributions and no fit curve, contributions alone, and so on. Hidden entries
reappear when the datasets drawn or the circuit change. Reports always include data and model curve.

### Frequency labels

*Label frequency…* (or `label>>1k`) labels the point nearest to that frequency, masked or not, in every selected
dataset on the Nyquist plot; with *Click labels a point*, clicking a point adds or removes its label. *Clear labels*
removes them. Turning off *Frequency labels* (plot *Options* menu, on by default, saved with the settings) hides them
without removing them; adding a label turns it on again.

### Mouse

Drag to zoom on a rectangle (a thin box zooms one axis only; on the Nyquist plot with *Same scale on both Nyquist
axes* on, both axes by the same factor), Shift-drag or right-drag to pan, wheel to zoom, double-click to autoscale and
show all hidden entries. A legend click hides or shows a series; on the Zr, Zi, |Z|, θ, −Zi, M″ and ε′, σ′ views it does so on
both plots of the view. Hovering a point shows its frequency, values and the model values. *Save PNG* exports the current
plot (with its residual plot).

### Masked points

*Data → Mask points in the current view* masks the unmasked points inside the visible rectangle of the plot on
screen (any 2D plot of the Spectra tab); zoom on the points first. In a view with two plots, the plot zoomed, panned or
clicked last counts (a click on the legend does not), so an outlier can be masked from the residual plot. *Unmask
selected datasets* brings the points back.

This command, like *Delete points in the current view*, acts on every selected dataset, also on one that the plot does
not draw because it is hidden in the legend or left out by *Datasets drawn at most* (Settings). The message says how many
points of such datasets were in the view. To spare a dataset, take it out of the selection.

Masking, unmasking and deleting points clear the fit results of the datasets whose points change. After a global fit
they also clear those of the other selected datasets of that fit, because its standard errors come from the points of
all its datasets; the message says for how many.

Masks apply to fits only: a masked point is left out of every fit, and everything else uses it. *Settings → Analysis →
Analyses leave out masked points* changes that for the DRT, the Kramers–Kronig test, Z-HIT, spline, smooth and average
(a masked outlier then no longer enters them; in an average, a point masked in every dataset keeps the mean of all).

* **Plots**: masked points stay on the plots, hollow. They do not count for autoscale, and the 3D view
  does not draw them (both are display only).
* **DRT, Z-HIT, the Kramers–Kronig test, average, spline and smooth** use masked points. Z-HIT still reports a real gap
  in the frequencies, for example after points are deleted.
* **Save data** writes every point, with a `masked` column (1 = masked) when a point of the dataset is masked. Reading the file back with *Table with
  column headers* restores the masks.
* **Frequency labels** can sit on masked points: masking a labelled point leaves its label in place.
* **Delete points in the current view** removes every point in view, masked or not (Undo brings them back); the confirmation
  says how many of them are masked, and how many belong to datasets the plot does not draw.

---

## 9. Distribution of relaxation times (DRT)

The **DRT** tab shows the distributions of the selected datasets (at most 12, or *Datasets drawn at most* in Settings
when that is lower; with Gold only one); the spectrum, residuals and peaks shown are those of the dataset shown in
Parameters (the one browsed to with ← →, or else the first selected), and with Gold that is the one computed.

### Model

$$Z(\omega) = R_\infty + R_\text{pol}\int_{-\infty}^{\infty} \frac{g(\tau)}{1 + j\omega\tau}\,d\ln\tau, \qquad \int g(\tau)\,d\ln\tau = 1$$

* $R_\infty$ is fitted together with g: one more unknown (≥ 0, not regularised) of the same least squares;
  $R_\text{pol}$ is the area of the fitted distribution. With Zi alone, $R_\infty$ is the mean of what remains of Zr.
  (Yappari 5.1 took $R_\infty$ = Zr at the highest frequency, too high when the high-frequency arc is not complete,
  the missing part showing up as extra peaks.)
* τ is log-spaced over $1/\omega_\text{max} … 1/\omega_\text{min}$ with the density of the data, at least 10 points
  per decade (so gaps in the frequencies leave no holes in g) and at most 20 (the cost grows as the cube of the
  number of τ values, so dense sweeps stay fast). Masked points are used.
* Discretised, the problem is $A\,x = y$, where x holds $R_\infty$ and g and y the chosen parts of Z, all divided by
  the span of Zr (Zr at the lowest minus Zr at the highest frequency, close to $R_\text{pol}$), which makes λ
  independent of the size of the impedance.

### Toolbar

* **Method**:
  * **Tikhonov (NNLS)**: $\min_g \lVert A g - y\rVert^2 + \lambda^2\lVert g\rVert^2$ with $g \ge 0$
    (active-set non-negative least squares, Bro & De Jong).
  * **Gold**: multiplicative deconvolution of the non-negative system; the number of iterations regularises
    (50 000 by default, 100 to 100 000 with the slider; fewer = smoother).
* **Data**: Zr and Zi, Zi only or Zr only.
* **λ** (or iterations for Gold): slider, value and **Search λ…** (see below). Larger λ = smoother g, larger misfit. The slider spans λ = 10⁻⁶ … 1
  (Gold: 100 … 100 000 iterations); a value typed outside it (λ from 10⁻¹² to 10³, Gold from 1 iteration) widens it.
* **Show**: g (distribution, normalised to an area of 1 over ln τ, so without a unit; $R_\text{pol}\,g$ is in the unit of Z), Spectrum (measured and rebuilt Zr, −Zi),
  Residuals (Zr − Zr drt and Zi − Zi drt, signed, absolute or % of |Z| as the *Residuals* setting says), Peaks (table).
* **Axis**: frequency (g placed at $f = 1/(2\pi\tau)$) or time constant (spectra placed at $\tau = 1/(2\pi f)$), for all
  views, so the peaks of g line up with the features of the spectra.
* **Autoscale**, and on the right **Save DRT** and **Save PNG** (the view shown).

Under the toolbar, in every view, a line gives the misfit, $R_\infty$, $R_\text{pol}$ and the number of peaks of the
dataset shown in Parameters, resistances in its unit of Z. When g shows several distributions, it says that the spectrum, residuals and peaks are
those of that one. It also says when selected datasets are left out because only so many are drawn at once, and names
those of the datasets computed whose DRT is not possible, with the reason; inductive points are reported there too.

### Choosing λ: Search λ

Scans λ from 10⁻⁶ to 1 (or Gold iterations from 100 to 50 000) and plots the rms misfit of the DRT and a re–im cross-validation (Zr predicted by a DRT
of Zi alone, its R∞ the mean of what remains of Zr, compared with the measured Zr, for information). The suggested value is the strongest regularisation
whose misfit stays within 10 % (and 0.1 percentage point) of the best one: the elbow where more smoothing starts to
cost accuracy. Click the plot to choose another value. The value chosen is used for every distribution drawn, for
*Save DRT* and for the DRT columns of *Save data*.

### Peaks

For each peak of g: $f = 1/(2\pi\tau)$, $\tau = \exp(\text{g-weighted mean of } \ln\tau)$,
$R = R_\text{pol} \times \text{area of the peak}$, $C = \tau / R$ (in the unit of Z of the dataset, and F, F·cm⁻² or F·cm⁻¹), and the
fraction of $R_\text{pol}$. Useful as start
values: each peak is roughly one R‖C (or R‖Q) element. The line under the toolbar gives $R_\infty$, $R_\text{pol}$
and the misfit; the line below the table says how $R_\infty$ was found and gives the grid size.
The g plot marks the same peaks on the curve of the dataset shown in Parameters: a dot on g at the τ of the peak, a dashed
line down to the axis, and the number of the peak in the table with its frequency (or τ, on the τ axis).

A peak is a stretch of g above 0.1 % of its maximum, split at the low points between its humps: two neighbouring
maxima are separate peaks when g between them falls below 75 % of the lower one, so overlapping arcs (two R‖C three
times apart in τ, for example) give one peak each, while a shallower dip is taken as a wiggle of one peak. Peaks with
less than 0.2 % of $R_\text{pol}$ are left out.

### Save DRT

Computes every selected dataset with the current settings and saves a text file: a summary line per dataset
(name, unit of Z in the column `Z_unit`, $R_\infty$, $R_\text{pol}$, misfit, and f, R, C of each peak), then each distribution, rebuilt spectrum
and peak list, with the units in the headings. For datasets in different units, a line above the summary gives the units of its R and C instead.
`g(tau)` has no unit: its area over ln τ is 1, and $R_\text{pol}$ is its scale. Read with *Auto*, the file gives the measured spectra it
contains, with their unit.

### Inductive data and DRT

The DRT in Yappari calculates a real, non-negative distribution $g(\tau) \ge 0$ using a series resistive-capacitive ($RC$) Voigt kernel. If the measured spectrum contains inductive features (such as high-frequency lead/cable inductance or low-frequency inductive loops from intermediate adsorption, pitting or dissolution), leave these points out to avoid distortion of $R_\infty$ and capacitive relaxation peaks: delete them, or turn on
*Analyses leave out masked points* (Settings tab, Analysis) and mask them. With that setting off, which is the default,
masks apply to circuit fits only and the DRT uses every point. For full-spectrum validation of data that include inductive behaviour, use the **Kramers–Kronig test** (Lin-KK, *Analysis menu*), which explicitly supports inductive branches ($j\omega L$).

---

## 10. Z-HIT

*Analysis → Z-HIT of selected datasets* (or `zhit`) checks the consistency of a spectrum (Kramers–Kronig type): ln|Z|
is rebuilt from the phase φ and compared with the measured |Z|. Large selections are computed one dataset at a time, with the progress
bar.

$$\ln\lvert Z(\omega_0)\rvert = C + \frac{2}{\pi}\int^{\omega_0}\varphi\,d\ln\omega - \frac{\pi}{6}\varphi' - \frac{\pi^3}{360}\varphi''' - \frac{\pi^5}{15120}\varphi^{(5)} - \frac{\pi^7}{604800}\varphi^{(7)}$$

Derivatives are with respect to ln ω; phase is in radians. The phase is first unwrapped: going up in frequency,
2π is added or subtracted where it jumps by more than π, so a phase crossing ±180° (Zr < 0) stays continuous;
ordinary spectra (Zr > 0) are not changed. It is then interpolated on a uniform ln ω
grid (natural cubic spline, at least 10 points per decade). By default, local degree-5 polynomial fits
over a two-decade window estimate the first, third and fifth derivatives; the seventh-derivative term
is zero. The integration constant C is the median difference between measured and reconstructed
ln|Z| within each checked range. The reconstructed impedance retains the measured phase.

**Endpoint treatment**

At the first and last frequencies, a centered polynomial window is unavailable. Evaluating third and
fifth derivatives at the edge of a shifted degree-5 fit can create an artificial bend in the reconstructed
Nyquist curve, even for smooth data. Within one decade of each range boundary, the correction now
smoothly transitions to the first-derivative term alone. Its slope comes from a local quadratic fit
over approximately half a decade (at least five interpolated grid points). At a boundary the higher-order
terms have zero weight; one decade inward the original full correction has full weight. The blend is
`t²(3 − 2t)`, with `t` the distance to the nearest endpoint in decades, limited to 1.

This is a numerical stabilization, not an exact reconstruction of missing phase outside the measured
range. It uses only phase and frequency: no pointwise adjustment to measured |Z| is made. The one
global normalization constant per range is still determined as described above. Edge errors can remain,
especially when a relaxation lies near a boundary; endpoint agreement is not guaranteed.
With a non-default `win`, the transition distance and local slope window scale in proportion to `win`;
with `deg=1`, the local slope fit is linear rather than quadratic.

**Eligibility and numerical safeguards**

- Each continuous range needs at least **10 distinct frequencies spanning at least 2 decades** (a factor
  of 100 in frequency). A dense but narrow sweep does not qualify. This conservative implementation
  rule keeps the full derivative window available; it is not a universal mathematical limit of Z-HIT.
- Frequencies must be finite and positive, and every impedance must be finite with **|Z| > 0**.
  Invalid points, invalid averages at duplicate frequencies, failed derivative calculations, and
  non-finite or zero reconstructed magnitudes reject that dataset with an explicit error.
- The two-decade requirement prevents the derivative window from collapsing on short ranges, where
  high derivatives can greatly amplify even 1% noise. It does not guarantee accuracy for every spectrum.
- The programmatic `Y.drt.zhit(ds, options)` interface accepts polynomial degrees 1–5 and a half-window
  `win` of at least 1 decade. A larger window requires a continuous span of at least `2 * win` decades.
  A checked range shorter than `4 * win` decades is named in the Log: most of its points are then near an end,
  where only the low-degree estimate applies, and even exact data can deviate by a few % there.

**Gaps and output**

Masked points are included (masks apply only to circuit fits). Duplicate frequencies are averaged, and so are points
closer than 2 % of the median log-frequency spacing (a cubic spline through two such points would swing far from the data).
A spacing exceeding both four times the median log-frequency spacing and half a decade splits the
spectrum into separate ranges. Each eligible range is reconstructed and normalized independently.
Ranges with too few points or insufficient frequency span are explicitly listed as **NOT checked** in
the Log. If no range qualifies, no reconstructed dataset is created.

New `zh_…` datasets contain **only checked points**. Unchecked measurements are not copied into the
reconstruction; the original dataset remains available alongside it. They have the unit of Z of the original. The Log reports the number of
checked versus total distinct-frequency points, RMS deviation, maximum absolute deviation and its
frequency. The deviation is `measured |Z| / reconstructed |Z| - 1`; RMS and maximum use checked points only.
For code callers, unchecked entries in `zr`, `zi` and `dev` are NaN; `unchecked` and `skippedRanges`
identify the omitted points/ranges.

**Interpretation**

Z-HIT is an approximate consistency check, **not a pass/fail proof** of causality or stationarity.
Noise, interpolation, endpoint derivatives, and sharp resonances can produce deviations even for
valid data. A low-frequency discrepancy may suggest drift, but should not be attributed to drift
without considering these limitations. Independent normalization across gaps cannot test the relative
magnitude offset between disconnected ranges. A constant multiplicative impedance error is also
absorbed into C. The DRT algorithms in the same `js/core/drt.js` file are separate from this Z-HIT procedure.

---

## 11. Kramers–Kronig test

*Analysis → Kramers–Kronig test of selected datasets* (or `kk`) checks a spectrum with the linear Kramers–Kronig test
(Lin-KK) of Boukamp and of Schönleber et al.: a model that obeys the Kramers–Kronig relations by construction is fitted
to Zr and Zi, and whatever the data do that such a model cannot follow is left in the residuals.

$$Z_\text{KK}(\omega) = R_0 + j\omega L + \frac{1}{j\omega C} + \sum_{k=1}^{M} \frac{R_k}{1 + j\omega\tau_k}$$

* The M time constants are fixed, log-spaced from $1/\omega_\text{max}$ to $1/\omega_\text{min}$. $R_0$, the $R_k$, L and
  1/C enter linearly: they come from one weighted linear least-squares fit (weights 1/|Z|, Householder QR with column
  pivoting), without start values or iterations. Each term is causal, linear and stable whatever its sign, so
  $Z_\text{KK}$ obeys the Kramers–Kronig relations for any values; negative $R_k$ are allowed.
* L takes up lead inductance and relaxations faster than $\tau_1$; C takes up blocking (capacitive) behaviour and
  relaxations slower than $\tau_M$.
* **Number of RC elements**: the fit is made for M = 1 … min(50, N/2), N distinct frequencies, and the smallest M whose
  rms residual stays within 10 % (and 0.1 percentage point) of the best one is kept: the elbow where more elements stop
  improving the fit, the same rule as the λ suggestion of the DRT. `kk>>M` uses M elements instead (1 to N − 2).
* **Residuals**, relative to the measured modulus: $\Delta_\text{re} = (Z_r - Z_{r,\text{KK}})/\lvert Z\rvert$ and
  $\Delta_\text{im} = (Z_i - Z_{i,\text{KK}})/\lvert Z\rvert$.

**Output**

New `kk_…` datasets hold $Z_\text{KK}$ at the distinct measured frequencies, with the parameters and the unit of Z of the original; they
are selected together with the originals, so every plot compares the two. The Log gives, for each dataset, M, the rms of
$\Delta_\text{re}$ and of $\Delta_\text{im}$, and the largest $\lvert Z - Z_\text{KK}\rvert/\lvert Z\rvert$ with its
frequency. Masked points are used (masks apply only to circuit fits) and duplicate frequencies are averaged; gaps in the
frequencies need no special treatment. A dataset needs at least 6 distinct frequencies, finite and positive, and a
finite, nonzero |Z|. Large selections are computed in slices, with the progress bar.

**Interpretation**

Residuals at the noise level, scattered around zero, mean the spectrum is consistent with a linear, causal and stable
system. Larger residuals, or residuals with a trend, often at low frequency where a sweep spends most of its time, point
to drift, non-linearity or instrument artefacts. Simulated spectra without noise give rms residuals of a few 0.01 % or
less. Like Z-HIT, this is a consistency check, **not a pass/fail proof**: many elements can follow part of a small
drift, and a spectrum cut off in the middle of a relaxation can leave larger residuals at its ends.

**For code callers**

`Y.kk.run(ds, options)` (`js/core/kk.js`) accepts `M` (fixed number of RC elements), `maxM` (50, the largest automatic
M), `cap` (true; false leaves out the series capacitance), `fit` (`'complex'`, the default; `'real'`: $R_0$ and the
$R_k$ from Zr alone, then L and C from what remains of Zi; `'imag'`: the $R_k$, L and C from Zi alone, then $R_0$ from
Zr; these are Boukamp's transform tests, where the part not fitted is predicted) and `c`, for Schönleber's criterion
instead of the elbow: M grows until $\mu = 1 - \sum_{R_k<0}\lvert R_k\rvert / \sum_{R_k\ge 0}\lvert R_k\rvert \le c$
(0.85 in the paper). The μ criterion can stop at a very small M, when the time constants fall between sharp relaxations
or when the spectrum needs negative $R_k$ (inductive loops, series C or L), which is why it is not the default. The
result holds `f`, `zr`, `zi`, `resRe`, `resIm`, `dev`, `rmsRe`, `rmsIm`, `rms`, `max`, `fmax`, `chi2ps` (Boukamp's
pseudo χ², $\sum(\Delta_\text{re}^2 + \Delta_\text{im}^2)$), `M`, `mu`, `tau`, `R`, `R0`, `L` and `C`.

B. A. Boukamp, *J. Electrochem. Soc.* **142** (1995) 1885; M. Schönleber, D. Klotz, E. Ivers-Tiffée,
*Electrochim. Acta* **131** (2014) 20.

---

## 12. Data operations

All act on the selected datasets (Data menu, or the command line). New datasets (spline, smooth, average, Z-HIT, Kramers–Kronig) have the
unit of Z of the datasets they are made from.

| Operation | Effect |
|---|---|
| **Normalize, or set the unit of Z** | See [below](#normalize-or-set-the-unit-of-z). |
| **Negate Zi** | $Z_i \to -Z_i$ (files written with the opposite sign convention). |
| **Add random noise** | Uniform noise in ±x % of \|Z\| added to Zr and Zi, Zr only or Zi only; or ±x % of each frequency added to f (tests; x below 100 %, so that the frequencies stay positive). |
| **Spline to a log frequency grid** | New datasets: natural cubic spline of Zr and Zi versus log f, on n log-spaced frequencies. Masked points are used. Points closer than 2 % of the median log-frequency spacing are averaged first. |
| **Smooth (Savitzky–Golay)** | New datasets: least-squares polynomial of degree d on 2s + 1 neighbours (frequencies taken as log-spaced); windows are shifted at the ends instead of shrunk. Masked points are used. |
| **Average selected datasets** | New dataset: point-by-point mean, masked points included; all datasets must have the same frequencies and one unit of Z. |
| **Simulate spectrum** | New dataset from the circuit and the values of the dataset shown, in its unit of Z (Ω without a dataset); frequencies from *Settings → Simulation*. |
| **Mask / Unmask / Delete points** | See [Masked points](#masked-points). |
| **Delete selected datasets** | At once, without a question: *Undo* appears next to the status message for 10 s (later: Data → Undo, or *Restore before* in the Log). |

Dataset list: click to select, Ctrl+click to add one, Shift+click for a range, Ctrl+A for all; Delete removes; F2
or double-click renames; drag to reorder. `select>>text` selects by name (regular expressions work).

### Normalize, or set the unit of Z

*Data → Normalize, or set the unit of Z…* acts on all selected datasets at once.

| Field | Meaning |
|---|---|
| Unit of the values read | The unit in which the numbers stand in the file. Change it when the file names none, or a wrong one. The choice always refers to the numbers of the file, so it can be changed again: kΩ and later Ω gives the numbers of the file. For a file of *Save data* with a `#normalization` line, it refers to the values before that normalization. The list has Ω, kΩ, MΩ and mΩ, each also ·cm² and ·cm, Ω·m² and Ω·m; for another one, choose the same unit without its prefix and a correction factor (µΩ: Ω and the factor 0.000001; Ω·mm²: Ω·m² and the factor 0.000001). If you also normalize by an area, multiply the area by this factor instead. |
| Keep that of each dataset | Offered, and chosen, only when the selected datasets are normalized in different ways: their unit can then be corrected without losing their areas. Any other choice is applied to all of them. |
| None | Z as read, in the unit above; an earlier normalization is undone |
| Correction factor k | $Z \times k$, in the same unit |
| Electrode area A | $Z \times A$, with A in cm²; Z is then in Ω·cm² |
| Resistivity | $Z \times A / L$, with A in cm² and L, the thickness of the sample, in cm (1 mm is 0.1); Z is then in Ω·cm |

An area or a thickness is applied only to values read in ohms (Ω, kΩ, mΩ …). Datasets read in Ω·cm² or Ω·cm are left out, so that they are not
normalized twice; the message says how many.

What changes with Z:

* **Standard deviations and parameters** are converted, so the model still goes through the points: R, L and A_w are multiplied by the same factor
  as Z, C and Q are divided by it, and n, τ, B, α and β stay.
* **χ²w and χ²red** are converted too. Fit results are cleared only when Zr and Zi change by two different factors.
* **The DRT** is computed again.
* **Limits that you set** are converted only when all datasets of the list change to another unit by the same factor. Otherwise they stay, and the
  message names them. They also stay when Z keeps its unit (a correction factor, another prefix): a limit of 50 Ω stays 50 Ω. The default limits are
  plain numbers and never change.
* **The plots** take new limits when the values change.

---

## 13. Saving

| Item | Content |
|---|---|
| **Save parameters of selected** | Tab-separated: one line per dataset with the unit of Z, R², χ²w, χ²red, and value and SE % of each parameter, whose heading names its unit (`R1/Ohm.cm2`, `C1/F.cm-2`). A column `normalization` is added when a dataset is normalized. For datasets in different units, lines above the table give the units of the parameters for each unit of Z. The line of the circuit says which unit χ² has. Yappari JS does not read this file back. |
| **Decimal mark** | The parameters, data and DRT text files write numbers with the *Local* mark (the one the browser's language uses), a point or a comma: *Settings → Data files*, and also in the *Save data* dialog. With the comma separator they are always points. |
| **Save data of selected…** | Measured and/or model Zr, Zi (and σ when present), one block per dataset, chosen separator, the unit in every heading ([layout](#layout-of-the-save-data-file)); masked points included, marked in a `masked` column. **Contributions** (off by default) adds `partK_Zr/Ohm`, `partK_Zi/Ohm` (at the row's frequency) for each part in series of the circuit (named on a `#contributions` line); values below 10⁻⁹ of the part's largest \|Z\| are written as 0. These columns are ignored when reading. Read back with *Auto*, the `Yappari_JS.xml` preset or *Table with column headers*, with names, units, σ, normalization and masks; a file with the model values only reads back as data. |
| **Report of selected datasets** | HTML: statistics, the unit of Z and where it comes from, parameters with their units, and six plots per dataset (Nyquist, Zr, Zi with residuals, \|Z\|, phase). Up to 30 datasets it opens in a new tab; otherwise it is downloaded (about 1000 datasets in one file at most). |
| **Save project** (Ctrl+S) | One JSON file with everything needed to go on, see [What a project holds](#what-a-project-holds). |
| **Save PNG** | The current plot. |
| **Save DRT** | *Save DRT* in the DRT tab, or *Analysis → Save the DRT of selected datasets…*: see [Save DRT](#save-drt). |
| **Settings file** | *Settings → Save settings… / Load settings… / Reset settings*: the fit, data and plot settings, and the start values and limits of new elements. Its `units` say that f is in Hz and that these start values and limits are plain numbers, used in the unit of each dataset. A setting that the program does not know, or whose value is not valid, is not used, and a message names it. |

The text files (parameters, data, DRT) write numbers with 9 significant digits, and units in plain letters: `Ohm`, `Ohm.cm2`, `Ohm.cm`,
`F.cm-2`, `F.s^(n-1).cm-2`. A project keeps all digits.

### Layout of the Save data file

```
#dataset name
#normalization area A/cm2=5.00000000E-1
freq/Hz  Zr/Ohm.cm2  Zi/Ohm.cm2  sigma_Zr/Ohm.cm2  sigma_Zi/Ohm.cm2  Zr_calc/Ohm.cm2  Zi_calc/Ohm.cm2  masked
1.00000000E+4  5.00000000E+0  -5.00000000E-1  …
```

One such block per dataset, in the unit of Z of that dataset. The `#normalization` line is there for a normalized dataset only (`factor k=…`,
`area A/cm2=…` or `resistivity A/cm2=… L/cm=…`): the values are those after the normalization, and it can still be undone after
reading. The `_calc` columns are there with *Model Zr, Zi*, the σ columns when a dataset has σ (NaN where a point has none), and `masked` when a point is
masked; σ and `masked` stand in all blocks as soon as one of the saved datasets has them. *Contributions* adds a line `#contributions` with the name of each part and its columns; *DRT* adds a table
`#drt` after the block of each dataset. Both are left out when the file is read.

### What a project holds

One `.json` file with the numbers themselves, not links to the data files:

* **each dataset**: name; f, Zr and Zi; the unit of Z, the unit in the file and the normalization; σ; masked points; frequency labels; parameter
  values with their fit ticks (also those of elements removed from the circuit) and the fit statistics; colour and marker;
* **the circuit**, with the limits (those that you set, with their unit of Z) and the shared flags;
* **the settings** (also *Show contributions*, *Show values*, *Plot labels*, *Frequency labels* and the DRT choices), the start values and
  limits of new elements, and the mode (Individual or Global);
* **the selection**, the dataset shown in Parameters, and the newest 5000 lines of the Log (without the *Restore before* buttons).

Not in the project: zooms, DRT results (computed again) and restore points. The file names its units:

```
{ "format": "yappari-js-project", "version": 2, "program": …, "saved": …,
  "units": { "f": "Hz", "parameters": { "Ohm.cm2": { "R1": "Ohm.cm2", "C1": "F.cm-2" } }, "elements": "plain numbers, …" },
  "settings": …, "elements": …, "model": { "cdc": "R1(R2C1)", "limits": { "R1": { "min": 0.5, "max": 100, "Z_unit": "Ohm.cm2" }, … }, "shared": … }, "fitMode": "single",
  "datasets": [ { "name": …, "unit": "Ohm.cm2", "norm": { "type": "area", "k": 0.5, "A": 0.5 }, "read": { "unit": "kOhm", "k": [1000, 1000], "hand": false },
                  "f": […], "zr": […], "zi": […], "mask": […], "sr": […], "si": […], "notes": …, "p": …, "fit": …, "stats": … } ], … }
```

`unit` is the unit of `zr`, `zi`, `sr` and `si`, after the normalization `norm`. `read` tells the unit in the file, the factors
from its numbers to Ω, Ω·cm² or Ω·cm, whether the unit was set by hand, and in `from` whether it was fixed by the `format` of the file or by a
`definition` (missing: named in the file, or in none). `units.parameters` gives the unit of each parameter (also of removed elements) for every unit of Z in the file. `Z_unit` of a limit is
the unit of Z for which you set it; the default limits, and those of parameters that do not depend on Z (n, τ …), have none. χ² (`chi2w`,
`chi2red` in `stats`) has no unit with the weights `mod2` and `sigma`, that of Z with `mod`, and its square with `unit`. A project in which a part is missing or damaged
(the unit of a dataset, a parameter, the limits …), or of another version (version 1.77 of the program and earlier wrote version 1, without units), is refused
with the name of that part, and nothing in memory changes. Only these parts may be missing: the frequency labels, the colours, the selection, the
dataset shown, the mode, the Log, and the values of elements removed from the circuit. To use an old project, open it in that version and save its data: see
*Open project* under [Reading data](#3-reading-data).

### Sizes and limits

**Files, datasets and points.** The program sets no maximum: read as many files as needed, together or one after the other; their spectra
go into one list, and one project holds them all.

**Size of a project.** The browser sets the limit, because a project is written and read as one text. In Chrome and Edge a text ends at
512 MB (536 870 888 characters). One project can therefore hold **about 8 million points**, or 5 million with σ: 80 000 spectra of 100
points, for example, or 75 000 with the results of a fit of 11 parameters. This is for numbers with all their digits (about 60 characters for a
point, 105 with σ); with the 5 or 6 digits of usual files a point takes about half of that, so up to twice as many fit. The results of a fit add
about 1 kB to a dataset. A larger project is not saved, and a message says so: delete datasets that are not needed, or save several projects.
Firefox and Safari hold longer texts (not tested).

| Spectra of 100 points | Size of the file | Save | Open |
|---|---|---|---|
| 1000, with fit results | 7 MB | 0.1 s | 0.1 s |
| 5000, with fit results | 33 MB | 0.3 s | 0.2 s |
| 20 000, with fit results | 132 MB | 1 s | 0.7 s |
| 80 000, without fit results | 460 MB | 3 s | 2 s |

Measured in Chromium on a desktop computer (Intel Core i7-12700).

| What | Limit |
|---|---|
| One data file | 512 MB in Chrome and Edge, as for a project; a larger file is refused with a message |
| One file of *Save data* or *Save DRT* | 512 MB in Chrome and Edge as well; a message says when it would be larger: save fewer datasets or columns at a time |
| Undo | 200 restore points and 256 MB for all of them, the oldest go first; none when the datasets alone take more (about 10 million points, or 6.5 million with σ): the Log says so, and Undo does nothing |
| Log | the newest 500 lines are shown, the newest 5000 kept for the project |
| Datasets drawn together | 60 (*Datasets drawn at most*, in Settings), with 24 names in a legend; up to 12 distributions in the DRT tab. Commands and fits act on the whole selection. |
| Points per spectrum | no limit for data that are read; *Simulate* and *Spline* make at most 100 000 |
| Smoothing | 1000 points on each side, degree 10 |
| Report | up to 30 datasets in a new tab, more in a file; about 1000 in one file, and a message says when it would be larger than 512 MB |
| Fit iterations | 65 535 |

Closing the page with datasets loaded asks for confirmation; data are not kept between sessions unless saved.

---

## 14. History, undo and the Log

Before every command or action that changes datasets, a **restore point** keeps the datasets (data, units and normalization, masks,
parameters, fit results, labels), the selection (with the dataset shown in the Parameters panel) and the circuit (with
its limits and *shared* flags). In the **Log** tab, the line of each such action has a *Restore before* button that
brings back that state; a restore can itself be restored or undone. `undo` (or *Data → Undo the last command*) goes back
one step at a time. Steps of the mouse wheel or the arrow keys on one parameter that follow each other (less than 1.5 s
apart) share one restore point and one line of the Log.

An action that replaces the settings or the start values of new elements (opening a project, loading or resetting
settings, changing or resetting start values) has a restore point too: undoing it, or *Restore before* on its line or
an earlier one, also brings back the settings or start values it replaced. For a project, the mode (Individual or Global) and the Log that
is saved with the next project come back as well. A single setting changed by hand has none.

Restore points are incremental: the data of a dataset (f, Zr, Zi, masks, σ) are copied only when they differ from
the newest restore point that holds that dataset; otherwise that copy is shared. A fit or a parameter change therefore
costs a few kilobytes, and only actions that change data (noise, masks, deleted points, normalisation …) copy them.
Restore points live in memory, up to 200 of them and 256 MB (the oldest are dropped first; none is kept when the datasets alone take
more, and Undo then says that the last change cannot be undone), and are lost when the page is closed: *Save project* keeps a state in a file.

---

## 15. Settings reference

| Group | Setting | Default | Meaning |
|---|---|---|---|
| Fit | Method | TRDL | See [Methods](#methods) (also in the Fit options tab). |
| | Weight of each point | 1/\|Z\|² | See [Quantity minimised](#quantity-minimised) (also in the Fit options tab). |
| | Maximum iterations | 2500 | Integer from 1 to 65535 (u16 > 0), synchronized with the Fit options tab. For Nelder–Mead one iteration is n simplex steps. |
| | Stop when χ² changes less than | 10⁻¹² | Relative change between two iterations. |
| Data files | Column separator | Detect automatically | 3-column files and saved data. |
| | Decimal mark of saved text files | Local | Local, point or comma; parameters, data and DRT files. |
| | Use measured standard deviations as weights | off | w = 1/σ² when the file has σ. |
| Analysis | Analyses leave out masked points | off | DRT, Kramers–Kronig test, Z-HIT, spline, smooth and average ignore masked points; off: masks apply to circuit fits only. |
| Simulation | Start, end frequency, points | 10⁻³ Hz, 10⁶ Hz, 128 | Log-spaced grid for *Simulate spectrum*; positive frequencies, 2 to 100 000 points. |
| Plots | Datasets drawn at most | 60 | Larger selections are thinned out for drawing. |
| | Scale axes to | Scale to data | Or Scale to model / Scale to both; also in the 2D plot toolbar. |
| | Autoscale | on | Update limits automatically; zoom or pan turns it off, double-click turns it on. |
| | Same scale on both Nyquist axes | on | |
| | Square Nyquist plot | off | Square frame and saved image, also in the plot Options menu. |
| | Residuals | Absolute | Or relative, % of \|Z\|. |
| | Phase unit | Degrees | Or radians. |
| Limits | Min, max, shared | per element | For the current circuit; *shared* is used by the global fit. Plain numbers, used in the unit of Z of each dataset. The units written next to them are those of the dataset shown in the Parameters panel: for a resistance Ω, Ω·cm² or Ω·cm. With no dataset selected, they are those that all datasets have in common; when these differ, those the limit was set for (Ω when you did not set it). The note under the table names the limits set for another unit of Z than the one shown. |
| Start values | Value, min, max, fitted | per element | Used when an element is added, as plain numbers in the unit of Z of each dataset; min below max, the value between them; stored in the browser; *Reset element values*. |

Settings read from a settings or project file, or kept by the browser, are checked the same way: a value of the wrong
type or outside its range (a non-positive frequency, more than 100 000 points, a DRT λ outside 10⁻¹² – 10³ or more than
100 000 Gold iterations, an unknown separator, theme or method) is not used; for a file, a message or the Log names it. Limits of the circuit that are not two
numbers with min below max fall back to those of the element when the browser kept them, and so do all limits kept by version 1.77 or earlier, which
name no unit of Z (the Log says so once); a project with such limits is refused. Spline: 3 to 100 000 frequencies; smoothing: 1 to 1000
points on each side, degree 0 to 10. The fit statistics of a project keep only the fields a fit writes, each with its
type, and dataset names are one line (line breaks and tabs become spaces).

---

## 16. Command line

Type in the field at the bottom of the window, Enter to run, ↑/↓ for the history. Commands act on the selected
datasets. Numbers accept SI prefixes where a frequency is expected (`1k`, `2.5M`, `10m`).

| Command | Action |
|---|---|
| `rndz>>x`, `rndzr>>x`, `rndzi>>x` | Add uniform noise of x % of \|Z\| to Zr and Zi, Zr only, Zi only |
| `rndf>>x` | Noise of ±x % of each frequency (tests), x below 100 |
| `negate_zi` | Change the sign of Zi |
| `spline>>n` | New datasets on n log-spaced frequencies |
| `smooth>>s&d` | Savitzky–Golay, s points on each side, degree d |
| `average` | Mean of the selected datasets, which must have one unit of Z |
| `fit`, `globalfit` | Fit the selected datasets one by one, or together |
| `clone_all`, `clone_active` | Copy the parameters of the dataset shown in the Parameters panel to all, or to the selected datasets; datasets with another unit of Z are left out |
| `mask`, `unmask` | Mask the points of the selected datasets inside the current plot view, also of datasets hidden in the legend, or show them all again |
| `mask>>f1&f2` | Mask the points from frequency f1 to f2 (Hz; 1k, 2.5M, 10m allowed), whatever the plot shows |
| `simulate` | New dataset from the circuit and the parameters of the dataset shown, in its unit of Z |
| `select>>text` | Select the datasets whose name contains text (regular expressions work) |
| `label>>f`, `unlabel` | Label the point nearest to f on the Nyquist plot (1k, 2.5M, 10m allowed); remove the labels |
| `contrib` | Show or hide the contributions |
| `drt`, `drt_save`, `drt_search` | Show the DRT; save it; search the regularisation |
| `zhit` | Z-HIT check |
| `kk`, `kk>>M` | Kramers–Kronig test (Lin-KK); M RC elements, chosen automatically when omitted |
| `demo` | Add 24 simulated SOFC spectra (650 to 880 °C) with their circuit and values |
| `undo` | Go back one step (repeat to go further) |
| `help` | The list of commands (also the **?** button) |

---

## 17. Mouse and keyboard

| Where | Action |
|---|---|
| Anywhere | F9 fit selected (Individual or Global, as set in the Fit options tab); Ctrl+S save project; both first take the value that is still being typed in a field; drop files to read them |
| Plots | Drag to zoom (a thin box: one axis only, or both by the same factor on an equal-scale Nyquist plot), Shift-drag or right-drag to pan, wheel to zoom, double-click to autoscale and show hidden series; click a legend entry to hide or show it, on both plots of the Zr, Zi, \|Z\|, θ, −Zi, M″ and ε′, σ′ views (or use Options ▸ Show or hide series…, or L with the plot focused, also on the DRT plots). 3D: drag to rotate, wheel to zoom, double-click to reset |
| Plot with the focus (Tab) | Arrows pan (Shift: small steps); + and − zoom; x and y zoom in on one axis, X and Y zoom out (both axes on the Nyquist plot while “Same scale on both Nyquist axes” is on); 0 or Home autoscale and show hidden series; L lists the series to show or hide; . and , step through the points and show their values; Enter labels the point (Nyquist, with “Click labels a point”) or chooses it (DRT λ search); Esc leaves the points. 3D: arrows rotate (Shift: small steps), + and − zoom, 0 or Home reset |
| Parameter value | Mouse wheel or ↑/↓ change the value; Shift for larger steps, Alt or Ctrl for smaller ones; Enter applies a typed value (on an unchanged value, it gives the value shown to the other selected datasets), Esc puts back the value shown before; with the mouse on the row or the focus in it, the plot shows the model at 0.9 and 1.1 times the parameter, with the band between them |
| Parameters tab | ← → right of the dataset name: cycle through the selected datasets (selection kept), or select the previous/next dataset when one is selected |
| Table of limits (Settings) | Enter or Tab takes the number typed; Enter on a number that stays keeps it for the unit of Z shown, when it was set for another one |
| Dataset list | ↑/↓ select, Home/End the first or last, Ctrl+A all, Shift+click or Shift+↑/↓ (Shift+Home/End) range, Ctrl+click one more (keys: Ctrl+↑/↓ or Ctrl+Home/End move the cursor, Space or Ctrl+Space adds or removes its row), Delete, F2 or double-click to rename (Enter keeps the name, Esc cancels), drag or Alt+↑/↓ to reorder |
| Circuit drawing | Click to select, or ←/→ next and previous element or group, ↑ the group around it, ↓ its first part; Delete or Backspace to remove, Ctrl+Z to undo, Esc to deselect |
| Templates list | ↑/↓ choose a template, Enter inserts it (a mouse pick inserts at once) |
| Tabs, plot views | ←/→ move between tabs, or between Nyquist, Zr, Zi, \|Z\|, θ, −Zi, M″, ε′, σ′ and 3D, when one has the focus |
| Menus | ↑/↓ move, ←/→ open the next menu, Home/End, Esc closes |
| Side panel edge | Drag to resize, ←/→ when focused, double-click to reset |
| Command line | Enter to run, ↑/↓ history |

---

## 18. Files of the program, tests

```
index.html            page layout
help.html             full built-in user manual
style.css             the whole look: page, plots, circuit drawing and report (light and dark)
js/core/namespace.js  global object Y; Y.defineCore keeps the source of DOM-free modules for the workers
js/core/units.js      every spelling of a unit, the unit in a heading, and the factors and doubts for the columns of a table
js/core/elements.js   element library: parameters, start values, limits, Z(ω)
js/core/circuit.js    circuit code parser and printer, tree editing, compiler, vectorised evaluator
js/core/linalg.js     Cholesky solve and inverse
js/core/fit.js        weights, residuals, TRDL, LM (bounded / unbounded), Nelder–Mead, statistics
js/core/globalfit.js  global fit with shared and local parameters (block Levenberg–Marquardt)
js/core/dataops.js    noise, Zi sign, correction factor, log spline, Savitzky–Golay, average, view selection
js/core/drt.js        DRT (Tikhonov NNLS, Gold, λ search, peaks) and Z-HIT
js/core/kk.js         Kramers–Kronig test (Lin-KK): linear least squares on a chain of RC elements
js/core/modelrank.js  Bayesian ranking (Laplace evidence, priors.txt parser, equivalent-circuit classes)
js/io/readers.js      3 columns, tables with headers, MFLI, ZView, VersaStudio, XML definitions, format detection; units through Y.units
js/io/writers.js      data, parameters, DRT, project files and XML definitions, each with its units; downloads
js/state.js           datasets with their units and normalization, selection, circuit, parameters, settings, event bus
js/history.js         restore points, undo
js/workers.js         Web Worker pool built from a Blob (works from file://), main-thread fallback
js/ui/*.js            theme (reads style.css), plots (canvas 2D and 3D), schematic, Model tab, DRT tab, panels, dialogs, menus, report, model search
js/app.js             start-up, tabs, side panel, fit bar
catalog/              topology catalogues (models_1..7_elements.txt), literature priors (priors.txt) and the papers behind them (prior_sources.tsv)
files/                example data files
config/definitions/   XML presets, index.json and schema documentation
script/               generate_models.py (series/parallel topology catalogue generator), mine_circuits.py (counts the circuits written
                      in open-access papers), build_priors.js (writes catalog/priors.txt from prior_sources.tsv)
tests/                node tests/run_core_tests.js runs core, IO, DRT, Z-HIT and review-fix tests;
                      run_units_tests.js covers units: spellings, tables, written files, projects, the commands and messages on units, and that
                      help.html says what the program does;
                      run_xml_tests.js, run_plot_tests.js, run_modelrank_tests.js, run_priors_tests.js, run_model_search_tests.js,
                      run_worker_search_tests.js cover XML presets, plot limits and masking, and model search;
                      python tests/browser_test.py [out_dir] drives index.html in headless Chromium (Playwright)
                      and saves screenshots
```

Run the numerical and XML suites from the project directory:

```sh
node tests/run_core_tests.js
node tests/run_units_tests.js
node tests/run_xml_tests.js
node tests/run_plot_tests.js
node tests/run_modelrank_tests.js
node tests/run_priors_tests.js
node tests/run_model_search_tests.js
node tests/run_worker_search_tests.js
```

For browser tests, install Python Playwright, Pillow and Chromium once, then run:

```sh
python -m pip install playwright pillow
python -m playwright install chromium
python tests/browser_test.py
```

Screenshots default to `test-output/browser`; an optional argument selects another output directory.
The browser suite uses the bundled samples and generates its own temporary MFLI and three-column
fixtures. It does not require a previous Node test run or additional sample files. Menu items are
selected by label so reordering the menus does not change which reader is tested.

No library and no build step: plain JavaScript, canvas plots, one page.

---

## 19. Differences from Yappari 5.1 (LabVIEW)

* Circuits of any depth instead of ten slots; readable parameter names instead of 4ZARR, 2MR1D …
* Standard errors for all methods; global fit with shared and local parameters; parallel batch fits.
* DRT with two methods (Tikhonov and Gold) and a λ search; Z-HIT; Kramers–Kronig test (Lin-KK); contributions of the parts in series; measured-error weights.
* JSON project files, which hold the unit of Z of every dataset. Custom formats use a native XML schema with detection rules; Yappari 5.1 definitions are not read.
* Restore points for every change of the data, the circuit or the parameters; no dependence on the Windows decimal separator; runs in any recent browser.

---

## 20. Citing

N. Dragoe, *Materials Lab* **2024**, 3, 230031, https://doi.org/10.54227/mlab.20230031

Documentation and the LabVIEW version: https://nitad54448.github.io/yappari-5-1/

### DRT and Kramers–Kronig references

* B. A. Boukamp, *J. Electrochem. Soc.* **1995**, 142, 1885 (Kramers–Kronig test); M. Schönleber, D. Klotz, E. Ivers-Tiffée, *Electrochim. Acta* **2014**, 131, 20 (Lin-KK).
* B. A. Boukamp, Distribution (function) of relaxation times, successor to complex nonlinear least squares analysis of electrochemical impedance spectroscopy?, *J. Phys. Energy* **2020**, 2, 042001, https://doi.org/10.1088/2515-7655/aba9e0.
* K. T. Malkow, Reply to 'A comment on "On the futility of the Fuoss–Kirkwood relation" by Gradišar & Boškoski (*Electrochem. Commun.* 182 (2026) 108100)', *SSRN* **2026**, https://ssrn.com/abstract=6952403; Ž. Gradišar, P. Boškoski, *Electrochem. Commun.* **2026**, 182, 108100, https://doi.org/10.1016/j.elecom.2025.108100.

---

## 21. Catalogue model search

In Individual mode, select exactly one dataset and open **Analysis → Search models**. Choose a maximum of 1–7 elements (default **5**) and allowed types (R, C, L, Q and W are checked). Put `models_1_elements.txt` through `models_7_elements.txt` in `catalog/` next to `index.html`; extensionless names also work. Files up to the chosen maximum load automatically. Each nonempty line is a Boukamp circuit; lines beginning with `#` are ignored. The file number must match the circuit's element count. Serve the application over HTTP/HTTPS so its catalogue can be fetched.

The search also fits, before the catalogue and in both ranking modes, the circuits listed in `catalog/priors.txt` that the catalogue files do not contain, as long as all their elements are ticked. The shipped catalogue has only R, C, L, Q and W, so circuits with Wo, Ws, G or HN come only from this list. Listed circuits with more elements than the chosen maximum are fitted when **Also fit the circuits listed in catalog/priors.txt that have more elements than the maximum** is ticked (off by default). The counts under *How the ranking works* tell how many circuits were added.

The search filters and counts eligible models before fitting, then shows a progress bar with completed/remaining models and completed fits. Each eligible circuit gets 32 random starts by default (selectable from 8 to 64). A start is the best of 16 random draws, scaled to the measured frequency and impedance window: the one whose curve is nearest to the data in ln|Z| and phase. Every start gets a short fit of up to 30 iterations. Short fits that came to the same χ² (within 0.1%) count as one result, and the six best different results are fitted to the end; when none of the six converges, the next six are tried, and so on. All fits use the current solver, weighting, sigma and tolerance; the iteration limit of the settings applies to the full fits. A circuit without a converged full fit is counted as rejected. More starts take longer and miss the best fit of a circuit less often. Every parameter is free, including Q's exponent and HN's shape parameters. The exponent of Q stays at 0.4 or above, and a circuit whose fit ends at 0.4 is rejected: such a Q stands for a resistor, and circuits made of several of them would fit any smooth curve. Models with at least as many parameters as real plus imaginary observations are skipped.

The search uses `Math.max(1, Math.min(12, (navigator.hardwareConcurrency || 4) - 1))` workers. They take their fits from one queue: as soon as a worker is done it gets the next fits, of the same circuit or of the next one, so no worker waits for the slowest fit of the others. The browser reports logical cores, not necessarily physical cores. If workers are unavailable, the existing main-thread fallback runs; Stop then waits for the current individual fit to finish.

Circuits with the same elements whose fitted curves differ on the dataset by less than 10% of the residuals (such as Voigt and ladder forms) are grouped into one equivalence class, retaining up to 100 classes in the live table. Two ranking modes are available:

- **Bayesian (default)**: ranks classes by posterior probability `P(M | D) ∝ P(D | M) · P(M)`, combining Laplace-approximated model evidence (`ln P(D | M)`) with literature prior weights from `catalog/priors.txt`: about the number of papers that use a circuit, and for circuits found in no paper a small weight that depends on their size and structure. Columns show posterior probability `P %`, `Δ ln P` relative to the best class, and `Prior` weight. When the residuals of the best fit vary smoothly with frequency, they are not independent noise: the log-likelihood of all circuits is then multiplied by `(1 - ρ)/(1 + ρ)`, with `ρ` the correlation of neighbouring residuals of the best fit (shown as *independent points* in the counts), so that a slightly better fit does not outweigh the prior.
- **BIC with element penalty**: ranks by `FOM` (**higher FOM is better**), with an **Element penalty λ slider** from 0 to 10 (step 0.25, default 1). Let `m=2*unmasked_points`, `k=number_of_fitted_parameters`, `e=number_of_elements`, and `SSEw=sum(weighted_residual²)` over real plus imaginary components. With sigma weights, FOM is `-SSEw - (k + λ*e)*ln(m)`; otherwise `-m*ln(max(SSEw/weighted_data_energy,1e-24)) - (k + λ*e)*ln(m)`.

By default, converged fits are kept and parameters at a limit, without a standard error, or with SE above the chosen threshold (default 50%) are listed in the **Notes** column; optional checkboxes in the setup dialog can discard such fits instead.

Click any column title to sort ascending/descending. Sorting only changes display order; retention always uses the ranking score (`ln P` or `FOM`). Residual mini-plots show Zr as a solid and Zi as a dashed line, with labeled percentage ticks, a zero line and logarithmic frequency ticks in Hz (written with SI prefixes: 100, 1.2k); each plot scales to its own residual range. The Residuals column sorts by RMS.

**Stop** retains completed full fits, including those of partially finished circuits; circuits that only had short fits are not listed. When the search ends or is stopped, the top-ranked row is selected and gets the focus, *Stop* goes away and *Cancel* becomes *Close*. The explanation of the ranking and the counts of the search are under *How the ranking works* above the table. From `file://` the search stops at once with a message saying that the catalogue needs a web server. Click a row (optionally choosing an equivalent form from its dropdown) and **Apply circuit** to stop and install its circuit, best fitted values, parameter limits from the search, all fit flags and statistics. Applying is undoable. **Cancel** (**Close** once the search has ended) or Escape stops the search and leaves the current model and parameters unchanged. The selected dataset stays protected while the results dialog is open. Worker circuit caches are bounded.
