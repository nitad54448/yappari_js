# Yappari JS

*Yet Another Program for Analysis and Research in Impedance*, browser version of
[Yappari 5.1](https://nitad54448.github.io/yappari-5-1/) (LabVIEW) by Nita Dragoe, Université Paris-Saclay, ICMMO.
One equivalent circuit is fitted to one or to thousands of impedance spectra ([how many](#sizes-and-limits)); the distribution of relaxation
times (DRT), the Z-HIT check and a Kramers–Kronig test (Lin-KK) complete the analysis.

Open the [program](https://nitad54448.github.io/yappari_js/index.html) in Chrome, Edge or Firefox;  no installation, and nothing is uploaded, all computations run in your browser. Settings, the last circuit with its limits, the element start values, [your own definitions of data files](#my-definitions) and the layout (tabs, side panel width) are remembered by the browser (localStorage), and it keeps a [recovery copy](#recovery-copies) of unsaved work on your computer.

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
   the DRT tab to see the four processes at 800 °C (a fifth, small peak marked ? comes from the noise and the wide arcs).
   When datasets of your own use another circuit, the demo asks first; Undo brings the circuit back.
2. **Build the circuit** in the **Model** tab: click elements of the palette, pick a template, or type a circuit
   code such as `R(RQ)(RQ)` and press *Apply*.
3. **Select a dataset** in the side panel (**Datasets** tab).
4. **Set start values** in the **Parameters** tab: type a value or turn the mouse wheel over its field. Tick the
   parameters to fit.
5. **Fit**: *Fit* in the top bar (or F9 from anywhere).
6. **Many spectra**: once one dataset fits well, *Parameters → Copy these values to: All datasets*, select all
   datasets (Ctrl+A in the list) and press *Fit*: they are fitted in parallel, each from its own start
   values. For spectra that change from one to the next (temperature, time, bias), the mode **Series** starts each fit from the
   result of its neighbour. Switch the mode to **Global** to fit them together with shared parameters.
7. **Save**: *Save project* (Ctrl+S), *Save data of selected…*, *Save parameters of selected* (File menu), or *Report of selected datasets* (Analysis menu).

---

## 2. The window

```
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│ Spectra  Model  DRT  Log  Help  About     File▾ Data▾ Analysis▾ │ ▶ Fit │ ⚙ Settings  Dark │
├───────────────────────────────────────────────────────────────┬──────────────────────────┤
│ plot toolbar (views, Scale to data, Options, Save PNG)        ┃ Datasets │Parameters│ Fit │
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
| **Spectra** | The impedance spectra of the selected datasets. The plot type is chosen in the toolbar: Nyquist, Zr, Zi, \|Z\| and θ (Bode), 3D. |
| **Model** | Circuit code, element palette, templates, circuit drawing, table of element equations. |
| **DRT** | Distribution of relaxation times, rebuilt spectrum, residuals and peak table, one view at a time. |
| **Log** | The actions and their messages, also those about [units](#units), with *Restore* buttons (see [History](#14-history-undo-and-the-log)). The reason why a greyed command cannot run now is shown in the status bar only. |
| **Help** | Not a tab: a link that opens the manual, `help.html`, in a window of its own, so the program stays visible beside it. |
| **About** | Short help, mouse and keys, citation. |
| **⚙ Settings** | Fit, data files, analysis, simulation and plot settings; parameter limits and *shared* flags; start values of new elements; settings file. |

The moon/sun button at the top right toggles dark and light mode; the first choice follows the system setting.

All colours, fonts and sizes come from the variables at the top of `style.css`: the page, the plots (dataset colours
`--series-1…`, contributions `--part-1…`, DRT `--drt-…`, font sizes, marker size, line width), the circuit drawing and the
report, which always uses the light values. The dark theme is one block that overrides some of them. Colours read by
the plots must be plain values (#hex, rgb(), rgba()).

**Menus** (header, left of Settings)

| Menu | Items |
|---|---|
| **File** | Read: Auto (detect the format). 3 columns · Table with column headers · ZView. BioLogic MPT · Gamry DTA · VersaStudio .par · Custom format, xml. Open project · Save project · Recovery copies. Save data of selected · Save parameters of selected · Save plot as PNG. Load the demo (24 SOFC spectra and their circuit). |
| **Data** | Undo the last command · Redo. Mask points in the current view · Unmask selected datasets · Delete points in the current view · Delete selected datasets. Correct unit of Z · Negate Zi. Add random noise · Spline to a log frequency grid · Smooth (Savitzky–Golay) · Average selected datasets. Simulate spectrum. |
| **Analysis** | Report of selected datasets. Show / Save the DRT of selected datasets · DRT λ search. Z-HIT of selected datasets · Kramers–Kronig test of selected datasets. Label a frequency on the Nyquist plot · Clear Nyquist labels. Search models. |

Items that cannot run in the current situation are greyed out, and their tooltip says why: no data loaded, no dataset
selected, no circuit, no plot on screen to save, no masked points to unmask, no labels to clear, nothing to undo or redo, a fit running, and so on. The
*Fit*, *Copy these values to*, *Save PNG* and DRT buttons, and the commands of the plot *Options* menu, follow the
same rules. The command line and the keyboard shortcuts still run the commands, which then say in the status line why not.

**Side panel**

| Tab | Content |
|---|---|
| **Datasets** | All datasets, newest on top. Colour square = plot colour; after the name ×k for a correction factor (point at the name to see how its values became Ω); mark on the right = fit status (green circle converged; amber triangle: a result not to be used as it is, with a misfit above 5 %, a parameter at a limit or not determined by the data, or an end at the iteration limit, stalled, without effect on the curve or with a singular system; red square failed). Selected datasets are tinted blue. With two datasets or more, ← → above the list show one after the other. |
| **Parameters** | Values of the dataset shown (the first selected one, or the one browsed to with ← →): name, value, unit, standard error (%), fit tick box (a dash when the selected datasets disagree; the tooltip gives the count, a click fits the parameter in all; in Global mode a padlock before it shows shared or local). Below: misfit and [noise of the points](#end-of-a-fit), χ²w, χ²red, R², weights, the end of the fit, notes (parameters at a limit or not determined by the data, n of a CPE above 1), what the fits from [other start values](#running-fits) gave (*Other starts*), the parameters that are strongly correlated, and C and the peak frequency of each R‖Q. At the bottom, with two datasets or more: *Copy these values to All datasets / Selected datasets*. The arrows ← → right of the dataset name (cut with … when it is long; the whole name shows on hover) show the previous or next dataset: with several datasets selected they cycle through those, and the selection is kept; with one selected they select the previous or next dataset of the list. |
| **Fit options** | What will be fitted (number of selected datasets, circuit), mode **Individual**, **Series** or **Global**, the tick box **Thorough search**, method, weights, max iterations and min χ² step (relative tolerance). With the Thorough search every fit is also made from many [other start values](#running-fits), which takes longer and finds the best minimum more often. The tooltip of the row *Mode* says what the mode shown does, and that of the row *Thorough search* what the box does in it. **Series** and **Global** need two or more selected datasets: with fewer, the list shows **Individual** and offers nothing else, a fit is an individual one, and the mode chosen is in force again as soon as two are selected. The browser remembers the box, ticked until you change it; no project and no settings file holds it. In Global mode a line says which method is used, when it is not the one chosen. The **Fit** button is in the top bar, immediately left of Settings. All four fit settings have the same names in Settings and stay synchronized with them. *Stop* is in the status bar, beside the progress, while a fit runs. |

Drag the **left edge of the side panel** to resize it (arrow keys when it has the focus; double-click resets).
The **?** at the bottom left lists the commands of the command line. The progress bar appears in the status bar
only while a job runs.

---

## 3. Reading data

All formats are in *File*. Several files can be chosen at once; their number has no fixed limit (see [Sizes and limits](#sizes-and-limits)). The file dialog shows the usual types of data files
(`.txt`, `.csv`, `.tsv`, `.tab`, `.dat`, `.data`, `.asc`, `.prn`, `.lvm`, `.z`, `.mpt`, `.dta`, `.par`; for *Auto* also
`.xml` definitions and `.json` projects), not documents or programs (pdf, doc, exe …). For a data file with another
extension, or none, choose *All files* in the dialog or drop the file on the window. *Custom format* shows all files.

* **Auto: detect the format** (also used for dropped files): each file is matched against the `<detect>` rules of
  [your own definitions](#my-definitions) and of the presets in `config/definitions/` (highest priority first, then the one with more rules, then your own),
  then against the built-in recognisers (Yappari JS Save data, VersaStudio,
  Gamry DTA, BioLogic MPT, ZView, MFLI CSV), then read as a table with column headers or as
  blocks of three numbers. The status bar names the format used and the unit of Z in the file. A definition that matches but cannot read the file
  is reported and the next candidate is tried. When `index.html` is opened from disk (`file://`) the presets cannot
  be fetched: your own definitions and the built-in recognisers are used.

Each spectrum becomes a **dataset** holding the frequency f (Hz), Zr and Zi (Ω; Zi negative for capacitive behaviour). Values in another unit are
converted when the file is read; they count as Ω when the file names none (see [Units](#units)).

Data files are text files. UTF-8, UTF-16 (*Unicode text* of Excel or Notepad) and the older one-byte code of Windows (µ, ², ° in files of
instrument programs) are decoded automatically. Excel workbooks (`.xlsx`, `.xls`) are not read: in Excel, save the sheet as *CSV UTF-8* or as
*Unicode text*; its plain *CSV* loses the sign Ω. Binary files (`.mpr` of EC-Lab, for example) are refused: export them as text. Rows without a frequency above 0, or with a missing or non-numeric value, are skipped and
reported, and so are the points that a LabOne file still gives as `nan`. A line of text between two rows (a remark) does not end a
sweep. In a table without headings, this holds when the frequencies go on behind it in the same steps; otherwise another dataset starts there, and
a row that stands alone between two such lines is left out, with a message. Numbers under headings that name something else than f, Zr and Zi,
such as a table of the admittance or of the DRT below the spectrum, are left out and reported; only *3 columns* reads them, as it takes the
columns by their position, and a message says so.

A file that was **cut off** in its last row (a copy that stopped, a full disk) is told by this row: nothing ends it, and it has fewer values than the row before, or its
last number stops before those above it. That number may be only the start of the one measured (-4 of -449.8), so it is not used, and a message says so.

**One spectrum per table.** When a table holds the Zr and Zi of several samples or temperatures side by side, only the first pair is read, and a message names the others. Read them
one after the other by the number of their columns (*Custom format, xml*), or give each its own file.

**Decimal point or comma.** The sign that a table uses is found from all its numbers: `1,5` means 1.5 where the comma is the decimal sign, and
`1,234.5` means 1234.5 where it groups the thousands. When no number tells which of the two it is (`1,000`), the comma counts as a decimal
comma, or as a sign for thousands where commas also separate the columns, and a message says so. In a line such as `1000,5 283,8 449,8` the
spaces separate the columns and the commas are decimal commas.

* **3 columns**: f, Zr, Zi, taken by their position, one dataset per file. The separator is detected or set in *Settings → Data files*. From the
  headings above the numbers come only the units (Hz and Ω when they or a line of units give none), and the sign when the third one is −Zi (`-Zi`,
  `-Z''`, `-Im(Z)`). When no heading names the third column and most of its values are above 0, a message says that it probably holds −Zi
  (then use *Data → Negate Zi*). A message quotes headings that name something else than f, Zr and Zi. Files of *Save data*, *Save DRT*, ZView and LabOne say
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
    and also multiples of them (`2*sigma_Zr`, `Zr (2 SD)`, `3σ Zr`), which are divided by their factor. With |Z| and the phase θ, those of both
    (`stddev |Z|`, `stddev Phase`) give σ² of Zr = (cos θ · σ of |Z|)² + (|Z| sin θ · σ of θ)², and σ² of Zi with sin and cos exchanged; that of |Z|
    alone counts for both parts. Not read are those in %, columns called only
    *deviation*, *error* or *residual*, and a conductivity σ (`sigma_re_S_m`).
  * **Calculated values** (a model, a fit, a simulation, a Kramers–Kronig test) are taken for Zr and Zi only when the file has no others, and a
    message says so.
  * **Masked points**: a `masked` column (1 = masked) or a `left_out` column (true = masked).
  * **Several sweeps** under one header become one dataset each. A `chunk` column (Zurich Instruments LabOne) separates them by its value; without
    one, a frequency that comes back (one already met in the current sweep, not just repeated on the next row) starts another dataset, together
    with the points just before it when the new sweep begins at a higher frequency than the last one (lower, for sweeps going up). When the
    frequencies start again or come back inside one dataset (a `chunk` or cycle number that does not change, *3 columns*), a message says so. Blocks
    written by *Save data* are never split; they are read back with names, units, σ, the correction factor and masked points.
  * **Columns without a heading**, such as the row numbers that pandas and R write in front, are not read and do no harm.

  With spaces between the columns, a unit in brackets stays with its heading (`Freq (kHz) Z' (kOhm) Z'' (kOhm)`). Fields in double quotes may hold
  the separator (`"1,000.5"`).
* **MFLI CSV preset** (`MFLI_csv.xml`, through Custom format, xml) (Zurich Instruments LabOne sweeper export, with `;`, `,` or a TAB between the fields): one line per field and sweep,
  `chunk;timestamp;size;fieldname;values…`. Each chunk is a dataset (`name_0`, `name_1` …), and a chunk number
  that comes again, as in files joined into one, gives another one (`name_0_2`), with a message; f comes from the
  `frequency` line (or `grid`), Z from `realz` and `imagz` (or `absz` and `phasez`, the phase in radians); points
  still `nan` are skipped and reported. The format fixes the units: Hz, Ω and radians (a unit behind the name of the phase counts before: `phasez (deg)`). Standard deviations (`realzstddev` and `imagzstddev`, or else those of |Z| and the phase, `abszstddev` and `phasezstddev`, combined as above) are kept for weighting.
* **ZView .z / .txt** (also available as the `MFLI_ZView.xml` custom preset): each block of numbers is a dataset. f, Z′ and Z″ are found by the
  headings above it (`Freq(Hz)`, `Z'(a)`, `Z''(b)`); without headings they are columns 1, 5 and 6, or 1, 2 and 3 when the rows have fewer than six numbers.
  Hz and Ω, unless the headings or a line of units name other units (the `Z'(a)` and `Z''(b)` of ZView name
  none). A file that ZView did not write is read as a plain table, as *Auto* reads one: by its headings (*Table with column headers*), or
  without usable headings as blocks of three numbers, except a table without headings and with six columns or more, which is taken
  for the layout of ZView (columns 1, 5 and 6). Files of *Save data* and *Save DRT* are read as *Auto* reads them. The files of other
  instruments (VersaStudio, Gamry, BioLogic) and the definitions with `<detect>` rules are not recognised by this entry: read those files
  with *Auto* or with their own entry.
* **BioLogic MPT**: EC-Lab ASCII text exports, not binary `.mpr` files. Reads the declared header-line count
  when present and resolves impedance columns by heading, including conversion of `-Im(Z)` to Zi,
  and their units (`freq/Hz`, `Re(Z)/Ohm`). A `cycle number`
  column separates cycles into datasets; without it, a frequency that comes back starts another dataset, as in any table (*Several sweeps* above).
  Empty or invalid numerical rows are skipped and reported. This imports impedance arrays, not all EC-Lab metadata.
* **Gamry DTA**: tab-delimited text containing `ZCURVE TABLE` (or numbered `ZCURVE` sections).
  Resolves frequency, real and imaginary impedance by their column headings, their units from the units row (`Hz`, `ohm`), and imports
  multiple impedance sections as separate datasets. Non-impedance tables are ignored. Files without an impedance
  section are rejected; numerical data is not guessed by column position.
* **VersaStudio .par**: each `<Segment>` with frequency and impedance (or E and I) columns; one without its end (a file that was cut off) is read as far as it goes, and a message says so. Hz and Ω are fixed by the format; Z = E/I from V and A,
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
* **Custom format, xml** (Yappari JS 1.5 and later): choose in the list *Definition* one of [your own definitions](#my-definitions) or a preset of the program
  (the filenames of `config/definitions/index.json`), load a definition, or edit the fields. Definitions use the
  application-native XML format, version 3 only: the table layout described here, the specialized layouts of instruments, and
  `<detect>` rules for *Auto*. The dialog supports single datasets,
  repeated literal headers, blank-line blocks, full or truncated labels, end markers, line skipping,
  Cartesian/polar impedance, units (the lists of the dialog offer the usual ones; a definition can name any unit of the table in [Units](#units), and the
  dialog keeps the unit of a definition that is loaded), imaginary sign reversal, explicit delimiters and decimal
  separators, comments, missing values and invalid-row policies. With the column-header layout, rows can be
  split into datasets by the value of a column and named after another column plus a suffix (`<groupBy>`), as
  the two SP2M presets do (see *SP2M formats* above). Preview data before importing it.
  The units of the definition count; without any, Hz, Ω and degrees. When the headings of the file, or the text above the numbers, say otherwise,
  a message says so.
  LabVIEW XML, INI and JSON definitions of Yappari 5.1 are not read, nor are XML definitions of version 1 or 2: the message says what to
  change in the file.

  Presets require HTTP(S) hosting (including GitHub Pages). Add your XML to `config/definitions/` and
  its filename to the `definitions` array in `index.json`; no Actions or build step is needed.
  The filename list is refreshed whenever the dialog opens, and the selected XML is fetched when chosen.
  See `config/definitions/README.md` for the schema and supported options. Where you cannot add files to that folder (the program opened from
  GitHub Pages, for example), *Keep in My definitions* keeps a definition in your browser instead: see [My definitions](#my-definitions).

* **Yappari JS export preset** (`Yappari_JS.xml`): reads files produced by Save data. Choose
  **Impedance to load**: Measured Zr, Zi; Model Zr, Zi; or Measured if present, otherwise model.
  Columns are found by heading for each dataset, so optional uncertainty columns do not shift the selection.
  Explicit measured/model choices report an error if that pair is missing in any dataset; they do not silently
  substitute the other pair. Dataset names, units, the correction factor and masks are restored; headings that do not name the unit of Z are an error. Measured uncertainties are
  retained for measured data only; they are not assigned to model data. DRT sections are excluded.

### Units

The program works in **Hz and Ω**, and in nothing else: every Z, every parameter and its limits, the plots, the DRT and the files written are
in these units (R in Ω, C in F, L in H). A file that gives Z in Ω·cm² (impedance times area) or in Ω·cm (resistivity) is converted to Ω when it
is read, with the electrode area and the thickness that you enter. The rules are the same for every format:

1. **A unit that the file clearly names is read**, with its prefix and its area or length (`kΩ`, `mΩ·cm²`, `Ω·m`).
2. **Ω·cm² and Ω·cm are converted to Ω**: a dialog asks for the electrode area, and for Ω·cm also the thickness (see [below](#conversion-to-ohms)).
3. **Where no unit is clearly named, Z counts as Ω**, f as Hz and a phase as degrees.
4. **The program never guesses.** When a unit is missing, contradictory or unreadable, a message says so. It is kept in the Log, with the name
   of the file and of the column. The status bar has room for the last message of a reading only; when there were several, it first says how many:
   look at the Log then. The manual lists
   [the messages, and what to do](https://nitad54448.github.io/yappari_js/help.html#unit-messages).
5. **Files written by Yappari JS always name their units** and are read back with them.
6. **The unit can be corrected at any time** with *Data → Correct unit of Z…* (see [Data operations](#correct-the-unit-of-z)).

| Quantity | Names in files | Converted to |
|---|---|---|
| impedance | `Ohm`, `ohms`, `Ω`, `Ом`, `V/A`, `V A-1`, `mV/mA` | Ω |
| impedance × area | the same with cm², m², dm², mm², µm² or nm², in front or behind: `Ohm.cm2`, `Ohm cm^2`, `Ω·cm²`, `Ohm*cm2`, `ohm-cm2`, `ohm_cm2`, `cm2 Ohm`, `V cm2/A`, `Ohm.m2`, `Ohm qcm`, `Ohm cmsq`, `Ohm cm carré` | Ω·cm² (1 Ω·m² = 10 000 Ω·cm², 1 Ω·mm² = 0.01 Ω·cm²) |
| resistivity | the same with cm, m, dm, mm, µm or nm: `Ohm.cm`, `Ω·m`, `Ohm-m` | Ω·cm (1 Ω·m = 100 Ω·cm, 1 Ω·mm = 0.1 Ω·cm) |
| frequency | `Hz`, `hertz`, `Гц`, `1/s`, `s^-1`, `cps`, `c/s`, `cycles/s`, `cycles per second` | Hz |
| angular frequency | `rad/s`, `rad s-1`, `radians per second`; also `1/s` or no unit when the column is named omega, ω, angular or circular frequency, Kreisfrequenz, Winkelfrequenz, pulsation or fréquence angulaire (also in Spanish and Italian) | Hz (divided by 2π) |
| phase | `deg`, `°`, `degrees`, `Grad` (German for degree), `rad`, `radians`; also in French, Italian, Spanish and Portuguese (`degrés`, `gradi`, `grados`, `graus`, `radianti`, `radianes`) | Zr = \|Z\| cos θ, Zi = \|Z\| sin θ |

Prefixes are T, G, M, k (or K), m, µ (or u), n and p, or the words (`kiloohm`, `megohm`). Capitals count: **M is mega, m is milli**, so
`MOHM` is MΩ and `mhz` is mHz; a message says so (`mohm` is mΩ without a message). Only M and m differ by their case: t, g, U and N stand for no
other prefix, so they are read as T, G, µ and n without a message (`gOhm` is GΩ). A phase takes the prefixes m and k only (`mrad`, `mdeg`). The word Omega is read as Ω where a unit stands (`kOmega cm2`).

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
| Zr (or \|Z\|) twice, in Ω and in Ω·cm² | the first of the two columns, or the one in the unit of Zi when the first is in another unit (Ω, Ω·cm² or Ω·cm: with two prefixes of one unit, as kΩ and Ω, the first column is read); a message names the column read |
| several columns of a frequency | the one named just f or frequency (`Frequency (Hz)`, not `Sampling frequency (Hz)`); when there is none, the first one that is not a start, end or set value of the sweep (`ActFreq`, not `StartFreq`), with a message |
| other quantities (E, I, Y, C, ε, M, log f, 1/f, √f) | *Auto*, *Table with column headers* and *ZView* never read them as Z or f; a file that has nothing else is refused, with the reason. *3 columns* and a custom table take the columns by their position, and a message quotes the headings that name something else. |

**Where the unit is shown**: in the message after reading, on the axes, next to the parameters and their limits, in the circuit drawing, the DRT
peaks table and the report. Point at the name of a dataset to see how its values became Ω: the unit in the file, the area and the thickness, and
what named the unit (the file, its format, a definition, your own choice, or nothing usable in the file). Values are shown
without a prefix (0.0121 Ω), except in the circuit drawing (12.1 mΩ). χ² has a unit only with the weights 1/|Z| (Ω) and 1 (Ω²), and is then shown with it.

#### Conversion to ohms

When a file gives Z in Ω·cm² or Ω·cm, with any prefix, the dialog *Convert Z to Ω* opens before its datasets are added. It asks once for all
datasets of the reading that are in the same unit; files in Ω are read without a question.

| Z in the file | What to enter | Z in Ω |
|---|---|---|
| Ω·cm² (impedance times area) | the electrode area A in cm² | $Z / A$ |
| Ω·cm (resistivity) | A in cm² and the thickness L of the sample in cm (1 mm is 0.1) | $Z \times L / A$ |

* Enter the values by which the measuring program multiplied Z; the result is then what it measured. To keep the numbers of the file, enter 1:
  every result in Ω is then the one in Ω·cm² or Ω·cm.
* *Cancel* leaves out the datasets in this unit and reads the others; a message names those left out.
* The area, the thickness and the unit in the file are kept with the dataset, so a wrong area can be corrected without reading the file again.

**Results per area** are not shown. To compare cells of different size, convert the saved values outside Yappari JS: the file of *Save parameters* and the
report give the formula and the new unit for the data, each parameter of the circuit, χ² and the errors. R in Ω·cm² is R × A, C in
F/cm² is C / A, with A in cm²; Q is divided by A too, and L and A_w are multiplied by it. A resistivity in Ω·cm is R × A / L. n, B, τ, the misfit, R² and the
standard errors in % do not change; when A has a relative error u_A %, the error of a converted parameter becomes √(SE² + u_A²).

### My definitions

A definition of a format of your own does not have to be loaded each time. **Keep in My definitions**, in the dialog *File → Custom format, xml*, keeps the
settings of the dialog in the browser, under their *Description*, which is their name. From then on:

* the list *Definition* of the dialog shows them in a group of their own, above the presets of the program;
* *File → Auto* and dropped files use those that have detection rules (the fields *Detect*), and the status bar then names the format as
  `Description (My definitions)`. A definition without rules is used only when you choose it in the dialog;
* this works wherever the program runs: from GitHub Pages, from another server, or from `index.html` opened from disk, where the presets cannot be loaded.

Keeping other settings under a name that the list already has replaces that definition, after a question. **Remove** takes the definition chosen in the list
out of it, after a question too, and leaves its settings in the dialog. The list holds up to 100 definitions.

The browser keeps the list on this computer, for the address that the program runs from (localStorage). Another browser, another computer or the same program at
another address (GitHub Pages and a copy on disk, for example) has a list of its own, a private window forgets it when it closes, and clearing the data of the site deletes it. No
project and no settings file holds it. So keep the file as well: **Save definition…** makes an XML file of the settings, which does not depend on the browser and can be passed on. On another
computer, *Load definition…* and then *Keep in My definitions* put it in the list there.

A list that this version of the program does not write (it has another format, or is damaged) is emptied, and a definition in it that cannot be used is removed. The Log
says so and names the definition: load its XML file again and keep it anew.

### Custom reading: local index.html versus a server

Opening `index.html` by double-click normally uses a `file://` URL. Browsers generally block the automatic
fetches of `config/definitions/index.json` and the XML presets in this mode. The list *Definition* then
shows **Not available** under *Presets of the program*, even though the files exist alongside index.html, and the line below it says why. Editing index.json alone
cannot overcome that browser restriction.

Custom reading still works locally: [your own definitions](#my-definitions) are in the list, and are used by *File → Auto*. For another one, open File → Custom format, xml → **Load definition…**, select an XML
file explicitly, then use **Preview data…** or **Choose data files…**. You can also enter manual settings,
or select a specialized File layout directly, including Yappari JS and its measured/model choice. Saving
an XML definition downloads a file; it never writes into config/definitions or updates index.json automatically.

For automatic presets, serve the whole application directory over HTTP(S), including GitHub Pages or a
local server. If Python is installed, run `python -m http.server 8000` from that directory and visit
`http://localhost:8000/`. The browser still performs all parsing and calculations locally; selected measurement
files are not uploaded to the static server. After publishing updates, hard-refresh to avoid old cached scripts.


* **Open project**: a `.json` project written by *Save project* (also opens when dropped), one at a time. It replaces the datasets, the
  circuit, the settings and the start values of new elements (Undo brings them back). The Log saved with it is
  shown in the Log tab, with its dates, and the Log kept for the project continues from it. Projects of
  version 1.84 or earlier are refused: see [What a project holds](#what-a-project-holds).
* **Dropped files** are read as with *File → Auto*. Drop an XML definition together with data files to read them
  with it instead.

The example files in `files/` cover most formats; `files/type_VersaStudio.par` is a real VersaStudio file. When only a comment of a file
names another unit than Ω, for example Ω·cm², and not the headings, the values are read as Ω, the Log quotes the comment, and
*Data → Correct unit of Z…* with that unit and the electrode area corrects it.

---

## 4. Building the circuit

### Circuit description code

Boukamp's code. Elements written next to each other are in **series**; `( )` puts its content in **parallel**;
`[ ]` puts its content in **series inside a parallel group**:

```
R(RQ)(Q[RW])   =   R1 + (R2 ‖ Q1) + (Q2 ‖ (R3 + W1))
```

Any depth of nesting is allowed. Numbers name the elements (`R1`, `Q2`); missing numbers are added, so the code
shown is always numbered: `R1(R2Q1)(Q2[R3W1])`. Spaces, commas, dashes and plus signs are ignored. Editing the circuit keeps
the values of the parameters whose element still exists, and an element that comes back (Undo) gets its old values
back. The text next to *Apply* gives the number of parameters of the applied circuit, or *No circuit*. The code is
checked as it is typed: an error is shown at once (with the circuit still in use), and a valid code that differs from
it is announced as *Not applied yet* with its number of parameters, *Apply* standing out until Enter or a click applies it.
A code not applied yet is not lost: a fit applies it first, and so does an element or a template inserted in the drawing (when a place was
selected there, a message asks to select it again in the new circuit). Only another circuit (a project opened, Undo) replaces it.

### Drawing editor (Model tab)

1. Click an element or a group in the drawing (a group is selected by clicking its dashed outline). With nothing
   selected, a new element goes at the end of the chain (*In series*) or in parallel with the whole circuit (*In parallel*); *Replace* needs a selection.
2. Choose where the next element goes: **In series**, **In parallel** or **Replace**.
3. Click an element of the palette, or pick a **template**.

*Delete* removes the selection, *Undo* (Ctrl+Z, Redo with Ctrl+Y) uses the same chronological history as Data → Undo the last command: circuit edits, parameter changes and data operations are undone in order, including their fit statistics. *Clear* empties the circuit, Esc deselects.
*Show contributions* (or `contrib`) colours each part of the series chain in the drawing, with the colours of the
contributions on the plots (see [What is drawn](#what-is-drawn)).
*Show values* (on by default) writes the parameter values of the dataset shown under each element: the focused
dataset, or the first selected one, named at the top left of the drawing. The first parameter of an element is
written as a value with an SI prefix (`1.23 kΩ`, `25 µF·sⁿ⁻¹`), the others as label = value (`n = 0.931`), with four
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

| Code | Element | Impedance | Parameters (element 1) | Start value without data; limits |
|---|---|---|---|---|
| R | Resistor | $Z = R$ | `R1` (Ω) | 100; 10⁻⁷ – 10¹⁰ |
| C | Capacitor | $Z = \dfrac{1}{j\omega C}$ | `C1` (F) | 10⁻⁹; 10⁻¹⁴ – 10⁵ |
| L | Inductor | $Z = j\omega L$ | `L1` (H) | 10⁻⁶; 10⁻¹⁰ – 10⁸ |
| Q | Constant phase element | $Z = \dfrac{1}{Q\,(j\omega)^{n}}$ | `Q1` (F·sⁿ⁻¹), `Q1_n` | Q 10⁻⁹, 10⁻¹⁴ – 10⁵; n = 1 (fitted by default), 0 – 1.2 (above 1 the fit [says so](#end-of-a-fit)) |
| W | Warburg, semi-infinite | $Z = \dfrac{A_w}{\sqrt{\omega}}\,(1 - j)$ | `W1` = A_w (Ω·s^−½) | 100; 10⁻⁶ – 10¹⁰ |
| Wo | Warburg open (finite length, reflective) | $Z = \dfrac{A_w}{\sqrt{j\omega}}\,\coth\!\left(B\sqrt{j\omega}\right)$ | `Wo1_A`, `Wo1_B` (s^½) | A 100, 10⁻⁶ – 10¹⁰; B 1, 10⁻⁴ – 10³ |
| Ws | Warburg short (finite length, transmissive) | $Z = \dfrac{A_w}{\sqrt{j\omega}}\,\tanh\!\left(B\sqrt{j\omega}\right)$ | `Ws1_A`, `Ws1_B` (s^½) | A 100, 10⁻⁶ – 10¹⁰; B 1, 10⁻⁴ – 10³ |
| G | Gerischer | $Z = \dfrac{R}{\sqrt{1 + j\omega\tau}}$ | `G1_R`, `G1_tau` (s) | R 100, 10⁻⁷ – 10¹⁰; τ 10⁻³, 10⁻⁹ – 10⁴ |
| HN | Havriliak–Negami | $Z = \dfrac{R}{\left(1 + (j\omega\tau)^{\alpha}\right)^{\beta}}$ | `HN1_R`, `HN1_tau`, `HN1_a`, `HN1_b` | R 100, 10⁻⁷ – 10¹⁰; τ 10⁻³, 10⁻⁹ – 10⁴; α, β = 1 (not fitted by default), 0.01 – 1 |

The start values of the table are the built-in ones: an element gets them only in a circuit built without data. In a dataset with points
every new element starts from the data instead (all its parameters but α and β of HN; n of a Q at 0.9), as told under
*New elements start from the data* below.

Remarks:

* **Q** with n = 1 is a capacitor, n = 0.5 a Warburg, n = 0 a resistor. For a Zarc (R‖Q) the equivalent capacitance
  is $C = (R^{1-n} Q)^{1/n}$ and the peak frequency $f_0 = 1/\left(2\pi (RQ)^{1/n}\right)$. The Parameters panel gives both for each parallel
  group of one R and one Q (a row such as *R2‖Q1*, also without a fit), and so does the report; after an individual or series fit with their
  [standard errors](#statistics).
* **W, Wo, Ws** follow Yappari's theory notes. For large B, Wo and Ws become a W whose A_w is their
  own A_w divided by √2, because W is written with √ω and Wo, Ws with √(jω). At low frequency Wo behaves as a capacitor, $Z_{Wo} \to 1/(j\omega C)$ with $C = B/A_w$, and Ws as a resistance,
  $Z_{Ws} \to A_w B$.
* **HN** includes Cole–Cole (β = 1) and Cole–Davidson (α = 1); α = β = 1 is a Debye (R‖C) relaxation with τ = RC.
* The composite elements of the LabVIEW version (Randles variants, M00x) are templates.
* Default values and limits of new elements can be changed in *Settings → Start values for new elements*.
* **New elements start from the data.** The parameters span many decades between systems (10⁻¹² F of a ceramic, 10⁻⁵ F of a
  double layer; mΩ of a battery, GΩ of a coating; 10⁻⁶ H of leads, 10³ H of a low-frequency inductive loop, where L ≈ R·τ),
  and a start value that leaves the element invisible in the measured window, or two arcs that start as twins, send the
  fit to a wrong minimum. In a dataset with data, a new element therefore starts from its unmasked points:
  * an R in series with all the rest at the smallest Z′; the other R, and the R of G and HN, at equal parts of the rise of Z′;
  * Q, C and L inside the circuit, and G, HN, Wo and Ws wherever they stand, each at an ω of its own, from high to low in the order of the circuit, with the value at
    which the impedance of the element is its part of the rise of Z′ (n = 0.9, when n is fitted; τ = 1/ω; B = 1/√ω). In a circuit that lets a
    direct current through, element i of N gets the ω at which Z′ has done (i − ½)/N of its rise; in one that blocks it (W, Wo,
    a C or Q in series), or with an inductive loop, the ω are evenly spaced on the logarithmic frequency axis. When −Z″ still grows
    at the lowest frequency, the last arc is taken to close outside the window;
  * a C, Q or W in series with all the rest from Z″ at the lowest frequency, an L from Z″ at the highest;
  * a W inside the circuit (as in the Randles circuit `R(Q[RW])`) with the value at which its |Z| at the lowest frequency is one part of the rise of Z′;
  * α and β of HN at 1.

  A start value typed in *Settings* for a parameter is used instead. So the order of the arcs in the circuit matters: write
  the fastest first. On 3400 simulated spectra of 17 circuits (0.5 % noise, sizes and time constants at random) 1.4 % of the
  fits from these values missed the best minimum, almost all of them with three arcs close to each other. With a slow arc written
  before a faster one of another kind it was more than half. The fits from [other start values](#running-fits) find the best minimum for nearly all
  of them with the *Thorough search*, and for most of them without it. Still look at the misfit and the residuals.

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

|Z| is the measured modulus. Measured σ come from the `realzstddev` and `imagzstddev` lines of MFLI csv files (without them, from `abszstddev` and `phasezstddev`)
and from the columns of standard deviations of a table (`sigma_Zr/Ohm`, `Zr_sd`, `stddev Zi`, `u_z_re_ohm_k2` …), with their own unit (see
[Units](#units)). χ²w and χ²red are in Ω² with the weight 1 and in Ω with 1/|Z|: they then depend on the size of |Z|, so compare them only between fits of the
same data.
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

  $$\mathrm{SE}(p_j) = \frac{100}{\lvert p_j\rvert}\sqrt{\max\left(\chi^2_\text{red}\,M_{jj},\ V_{jj}\right)}, \qquad M = (J^\mathsf{T}J)^{-1}, \qquad V = M\,J^\mathsf{T}\operatorname{diag}(e_i^2)\,J\,M, \qquad e_i = \frac{r_i}{1 - h_i}, \qquad h_i = \left(J M J^\mathsf{T}\right)_{ii}$$

  with J the Jacobian of the weighted residuals r at the solution (central differences, one-sided next to a limit): the larger of two
  variances of the parameter. $\chi^2_\text{red}\,M$ is the usual covariance, and the only one in versions before 1.89. It takes every
  value to have the same variance in units of its weight, which holds when the weights follow the noise. When they do not, its errors are too
  small for the parameters that hang on the noisier values, and too large for the others. V takes the square of each residual for the
  variance of its own value, whatever the weights are ("sandwich" covariance of White, in the form HC3 of MacKinnon and White, close to the
  jackknife): $h_i$ is the leverage of residual i, and $e_i$ the residual that value would have against a fit made without it. Mean error
  divided by the scatter of repeated fits, the smallest and the largest over the parameters, on simulated spectra (400 fits each; in brackets
  how often the true value lies within ±1.96 errors):

  | Spectra | SE (the larger of the two) | χ²red M alone | V alone |
  |---|---|---|---|
  | two arcs, 60 points, weight 1/\|Z\|², noise ∝ \|Z\| (the weights follow the noise) | 1.02 – 1.20 (96 %) | 0.97 – 1.12 (95 %) | 0.99 – 1.16 (95 %) |
  | the same, constant noise | 0.92 – 4.99 (97 %) | 0.44 – 4.99 (90 %) | 0.92 – 0.99 (93 %) |
  | the same, weight 1, noise ∝ \|Z\| | 1.04 – 6.87 (98 %) | 0.65 – 6.87 (94 %) | 1.04 – 1.14 (96 %) |
  | the same, weight 1/\|Z\|², noise 10 times larger at low frequency | 1.08 – 3.06 (98 %) | 0.79 – 3.06 (95 %) | 1.05 – 1.16 (96 %) |
  | the same, one point in ten with 8 times the noise | 1.03 – 1.09 (98 %) | 0.90 – 0.98 (94 %) | 0.87 – 0.98 (97 %) |
  | an inductance seen at the highest frequencies only, constant noise | 1.01 – 1.68 (94 %) | 0.47 – 1.68 (82 %) | 1.00 – 1.21 (93 %) |
  | R(RQ), 8 points, the weights follow the noise | 1.22 – 1.35 (96 %) | 0.93 – 1.05 (94 %) | 1.16 – 1.27 (93 %) |
  | R(RQ), 8 points, constant noise | 1.16 – 1.78 (94 %) | 0.47 – 1.77 (85 %) | 1.14 – 1.33 (93 %) |

  V alone would do for noise. The larger of the two is taken because of the fits in which the circuit does not describe the data: their
  residuals are not noise. The curve passes on one side of several points in a row, the residuals are small where the fit is good, and V
  then gives the parameters taken from that part errors far below their distance from the true values. On a simulated spectrum with an
  inductance that the circuit leaves out (misfit 3.4 %, noise 0.1 %) the errors of V are 0.08 to 0.22 times those of χ²red M, and the values
  lie 3.3 to 3.7 such errors from the true ones (0.3 to 0.8 errors of χ²red M). On a measured spectrum fitted to 13 %, a resistance would
  get ±0.26 % in place of ±1.8 %. χ²red M spreads the misfit over all the values. So no error is smaller than in earlier versions, and
  none is smaller than what the residuals of the values it hangs on say.

  Four things to know. The errors say what noise does to the values of this circuit: they do not hold the error of a circuit that does
  not describe the data, and with a misfit well above the [noise](#end-of-a-fit) of the data a value can lie many errors from the truth
  (3 to 50 with a small third arc left out). The errors of the values are taken as independent of each other. When the weights do not
  follow the noise, the errors of some parameters stay too large, as before (up to 7 times in the table). And with few points the error
  is on the large side (by 20 to 35 % with 8 points). A result that a project holds from a version before 1.89 keeps its errors until
  the dataset is fitted again.

  Given for every method; a parameter that ends on a limit gets none, but it stays in $J^\mathsf{T}J$ when the data
  determine it, so the errors of the others include what is not known about it. With measured σ as weights the factor of M is $\max(1, \chi^2_\text{red})$: the σ give the scale, and a fit
  worse than they allow widens the errors, never narrows them. A parameter the data do not determine (it has no
  effect, or cannot be told apart from another one, as R1 and R2 in series) gets none, and the errors of the others
  are given with it left out; the message of the fit [names it](#end-of-a-fit). A fit needs more values (2N) than fitted parameters;
  otherwise it is refused. Large errors (tens of %) or strongly correlated parameters usually mean the
  data do not determine that parameter: fix it or simplify the circuit.

* Standard errors of C and of the peak frequency $f_0$ of an R‖Q, in %, the larger of the two in the same way:

  $$100\sqrt{\max\left(\chi^2_\text{red}\; g^\mathsf{T} M g,\ g^\mathsf{T} V g\right)}, \qquad g = \left(\tfrac{1}{n} - 1,\ \tfrac{1}{n},\ -\tfrac{\ln RQ}{n^2}\right) \text{ for } C, \quad g = \left(-\tfrac{1}{n},\ -\tfrac{1}{n},\ \tfrac{\ln RQ}{n^2}\right) \text{ for } f_0$$

  the derivatives with respect to ln R, ln Q and n. With weights that follow the noise these errors agree with the scatter of repeated fits. Do not add up the errors of R, Q and
  n instead: Q and n always go together, and the sum is up to 6 times too large.

* Correlation of two parameters, from M: how the circuit and the frequencies tie two parameters together, whatever the residuals are:

  $$r_{ij} = \frac{M_{ij}}{\sqrt{M_{ii}\,M_{jj}}}, \qquad M = (J^\mathsf{T}J)^{-1}$$

  The Parameters panel (*Correlated*) and the report name the pairs with |r| above 0.995, or above 0.999 for two parameters of the same
  element (Q and n of a CPE always go together). A change of one is then almost made up for by a change of the other: the curve can be
  good while both values are uncertain. Hold one of them fixed at a known value, take a simpler circuit, or measure a wider range of
  frequencies. The pairs are given for individual and series fits, up to 20 000 points in a dataset.

### Methods

| Method | Description |
|---|---|
| **TRDL** (default) | Trust-region dogleg with box bounds (dogbox variant). Robust, respects the limits. A parameter on a limit that the Gauss–Newton step would push further out is held there for that step, so the fit does not crawl along the limit. |
| **LMB** | Levenberg–Marquardt with bounds (projection). |
| **LM** | Levenberg–Marquardt without bounds (limits ignored). |
| **NM** | Nelder–Mead simplex with bounds. No derivatives; slower, useful from poor start values. One iteration counts n simplex steps (n fitted parameters), about the model evaluations of one iteration of the other methods. The short fits from [other start values](#running-fits) are made by TRDL. |

Parameters spanning decades (R, C, L, Q, A_w, B, τ) are fitted internally as $x = \ln p$: they stay positive and
values of very different size are handled evenly; the solution is the same. A lower limit of 0 keeps this; with a
negative lower limit the parameter is fitted linearly, scaled by its start value. n, α and β are varied in absolute
steps. Limits are set per parameter in *Settings → Parameter limits for the current circuit*; a value typed outside
them is brought back to the nearest limit, with a message (not with the method LM, which has no limits: there the value stays as typed).
The limits are common to all datasets.

### Running fits

* **Individual** mode: each selected dataset is fitted on its own, from its own start values, in parallel Web
  Workers (the status bar shows how many). *Stop*, in the status bar beside the progress, ends a running batch at once: the datasets already fitted keep
  their results, the fits still running are abandoned (their workers are replaced) and those datasets keep their
  values. A running global fit is stopped at once and its result discarded (parameters unchanged). Only when the browser cannot start
  workers, so that the fits run in the window itself (see below), does *Stop* wait for the fit that is running, and a global fit
  cannot be stopped then: a message says so.
* **Other start values**: a fit can converge in a wrong minimum. The program therefore fits from other start values than yours as well, and keeps a result
  that is clearly better. It does so in one of two ways:
  * **Thorough search**: the fit is also made from 64 or more other sets of start values, whatever its result looks like.
  * **Second try**: the fit is made from other start values only when its result looks like a wrong minimum, and then once, from 16 or more sets. A result
    looks like a wrong minimum when the fit did not end with a plain `converged` (a parameter at a limit or not determined by the data, the
    iteration limit, a fit that stopped without progress, a singular system, or no result at all because the model could not be computed at your
    start values), or when the misfit is more than 1.1 times the [noise of the points](#end-of-a-fit). A wrong minimum does not always show: in one of the
    fits counted below its misfit was 0.81 % at a noise of 0.78 %.
  * The tick box **Thorough search** in *Fit options* chooses between the two (the command `thorough` switches it too). It is ticked until you change it.
    The browser remembers it; no project and no settings file holds it. Which fit gets which:

    | Fit | *Thorough search* ticked | Not ticked |
    |---|---|---|
    | Individual: each selected dataset | Thorough search | Second try |
    | Series: the first dataset, which is the one shown in Parameters | Thorough search | Second try |
    | Series: each of the other datasets, which starts from the result of its neighbour | Second try | Second try (the box changes nothing for these datasets) |
    | Global | The datasets are fitted as a series first, and the global fit is then made from 10 sets of start values: see [Global fit](#7-global-fit) | One global fit, from the values given |

    In the Fit options, the tooltip of the row *Thorough search* says what the box does in the mode shown, and the tooltip of the row *Mode* what that mode does.
  * The other start values are those [taken from the data](#5-circuit-elements-and-equations), the same ones with
    the places of the arcs exchanged, and 63 more sets (15 for a second try), made from them at random inside the limits. Each set gets a short fit of 30 iterations,
    and the six best different results (three for a second try) are fitted to the end. The short fits are made by the method of the fit; those of a fit by
    Nelder–Mead (NM) by the trust-region dogleg method, with the same limits, because 30 iterations of a simplex tell little about a start: their results are
    then fitted to the end by Nelder–Mead.
  * Another result replaces the first one only when its χ²w is lower by more than 10 χ²red; after a first fit that did not converge, any lower χ²w is enough.
    So a fit never gets worse, and among results that
    are as good as each other the one from your start values stays. Equal arcs are put in the order that they have in your start values.
  * The message and the Parameters panel (*Other starts*) say what came out: `found from other start values (those given led to a misfit of 5.97 %)`,
    `found from other start values (those given led to no result)` when the fit from your values failed, or
    `no better fit from 65 other starts`. The random numbers are always the same ones, so the same fit gives the same result again.
  * To keep a fit in the minimum that you want, set limits or hold parameters fixed: the fits from other start values respect both.
  * With *Max iterations* at 30 or fewer the Thorough search is not made, and a fit that stopped at this limit gets no second try: so low a limit is the way
    to follow a fit step by step from its own values. A line under the tick box says so, for as long as the box is ticked.
  * The Thorough search takes 0.02 s (5 parameters) to 0.2 s (13 parameters) for a spectrum of 81 points on one thread; a fit with a second try where it
    looks wrong, 0.001 to 0.08 s. A second try takes 10 to 15 times as long as a fit. By Nelder–Mead, which is slower itself, the Thorough search takes 0.03 to
    0.7 s. For many spectra see [Sizes and limits](#sizes-and-limits).
  * Of 240 simulated fits of 4 circuits (5 to 13 parameters, 0.5 % noise; half from the start values taken from the data, half from those of new elements) 58
    first fits ended in a wrong minimum (χ² more than 10 % above the best one), 2 after the second try, and none with the Thorough search. These numbers are for
    the default method (TRDL). By the other methods the Thorough search left none of the 240 wrong either: of the first fits 57 (LMB), 101 (LM) and 76 (NM) were
    wrong, and 2, 1 and 3 after the second try. A simulated annealing before the fit
    was slower and less sure (75 wrong with 20 000 curves, in 2 to 9 times the time of the search; 42 with 100 000), so the program has none. On 1200 simulated spectra of 20 circuits (0.5 % noise, arcs of
    random size and order) 128 first fits ended in a wrong minimum, and 11 after the second try (version 1.88, which made none after a stop at the iteration limit).
* **Series** mode (or `seriesfit`): for spectra that change little from one to the next. The dataset shown in Parameters is fitted first, from its own
  start values; the fits then go up and down the list from it, each one starting from the result of its neighbour. So good start values are
  needed for one dataset only, and the order of the list is the order of the series (drag the datasets, or Alt+↑/↓, to change it). When a fit does not come to a good
  end, or ends worse than the values the dataset had, it is done again from those values and the better result is kept; a bad result is not handed on. Parameters that are
  not ticked keep their value in each dataset. With the 24 demo spectra and one common set of start values, 1 to 13 of the individual fits ended in a wrong
  minimum, one at most after the second try, and none in a series. *Stop* keeps the datasets already fitted.
  * A series needs the fits from other start values too: at one end of it the data often hardly tell the arcs apart, and a wrong minimum there would be handed on.
    The first dataset, which all the others start from, therefore gets what an individual fit gets: the Thorough search when its box is ticked, a second try when
    it is not. Each of the other datasets gets a second try, with the box ticked or not: only when its result looks like a wrong minimum is it fitted from other
    start values. The
    second tries run on the workers that the series leaves free. Where one finds a better minimum, the neighbours on both sides are fitted
    once more from there, for as long as they get better too. In simulated series of 25 spectra like those of the demo, but from 500 to 860 °C, 517 of
    1125 fits were wrong without second tries, and none with them.
* **Series** and **Global** need two or more selected datasets. With fewer, the list *Mode* of the Fit options shows Individual and offers nothing else, and
  *Fit* (F9) makes an individual fit. The mode that you chose is not lost: it is in force again as soon as two datasets are selected.
* A worker that stops by itself (in practice out of memory) is replaced by a fresh one, and the fit it was running
  is tried once more there; a fit that stops a worker twice is reported as failed. Fits run in this window only
  when the browser cannot start workers at all, or when they stop before they have started.
* A fit that stops on tiny steps is checked with one Gauss-Newton step; if χ² could still drop noticeably it is
  reported as *stalled, not a minimum* (amber), not as converged.
* Fit flags (the tick boxes) are per dataset and are copied with the values by *Copy these values to …*.
  See [Parameters panel with several datasets](#parameters-panel-with-several-datasets).
* Start values: type them, or turn the mouse wheel over a value (Shift: larger steps, Alt: smaller), or use the
  arrow keys. The model curve follows immediately. One notch of the wheel is one step; on a trackpad a step takes the travel of a notch. When the
  list of parameters is longer than the panel, the wheel changes a value only over its field, and scrolls the list elsewhere.
* *Simulate spectrum* (Data menu) creates a dataset from the circuit and the values of the dataset shown, over the
  frequency range set in *Settings → Simulation*.

### Parameters panel with several datasets

The panel shows the values of one selected dataset, the first one of the list until ← → are used; *and N more*
next to its name tells how many others are selected. With several datasets selected, ← → cycle through **the
selected datasets only** and keep the selection, so the marks below stay valid while browsing. To work on one
dataset alone, select only that one in the Datasets tab; ← → then step through the whole list. Every change made here applies to **all selected datasets**: a typed value, a mouse-wheel or
arrow-key step, a fit tick, a shared/local padlock. One restore point covers the change for all of them.
Changing a fit tick clears the previous fit statistics and standard errors; refit to calculate statistics for the new free-parameter set. Undo restores the earlier flags and statistics.

| What you see | Meaning | A click |
|---|---|---|
| ☑ fit tick | Fitted in every selected dataset | Holds it fixed in all |
| ☐ empty tick, grey name and value | Held fixed in every selected dataset | Fits it in all |
| ▬ amber dash in the tick box | *Mixed*: fitted in some selected datasets only (the tooltip gives the count, e.g. 2 of 5) | Fits it in all |
| 🔒 grey closed padlock (while the mode Global is in force) | Shared: one value for all datasets in the global fit | Makes it local |
| 🔓 amber open padlock (while the mode Global is in force) | Local: one value per dataset in the global fit | Makes it shared |
| ±x % next to the value | Standard error of the last fit; amber *>100%* when the error is larger than the value (the data do not determine the parameter: fix it, or use a simpler circuit), amber *limit* when the parameter ended on a limit; nothing when there is no error, and a *Note* below then names the parameter | — |

The padlocks appear only while the mode **Global** is in force: it is chosen in the Fit options tab, and two or more datasets are selected. The name and the value of a parameter held fixed are grey, its padlock
is not. Shared or
local is a property of the circuit's parameter (the same as the *shared* column of *Settings → Parameter limits*),
not of a dataset. Amber marks what deserves a look: a mixed tick (an individual fit then fits different parameters
in different datasets; a global fit uses the ticks of the dataset shown, see below) or a local parameter in a
global fit.

### End of a fit

Every normal end is reported as `converged`, followed by the rule that stopped it (status bar, Parameters tab, Log):

* `χ² change below the tolerance`: χ² changed by less than the tolerance (Settings, relative) twice in a row;
* `no step lowers χ² further` or `steps below numerical resolution`: the minimum is reached to the precision of the
  computer, a frequent end with the very small default tolerance (10⁻¹²): about every second fit by TRDL, fewer by LMB and LM;
* `zero gradient`, `simplex collapsed` (Nelder–Mead, its usual end): the same, seen by other tests.

All are equally good minima. In a fit of several datasets, a dataset without a ticked parameter is not fitted: its message is
`no free parameters: statistics only`, it gets χ² and R² of its values, with the mark of a converged fit unless its curve is far from the
points, and the summary counts it apart ("has no parameter ticked"). The other ends have an amber triangle in the list:

* `converged: …; at a limit: R1`: the fit converged with that parameter on a limit, shown as a warning: the minimum
  lies outside the limits (widen them in *Settings*), or the fit went to a wrong minimum (other start values);
* `converged: …; not determined by the data: R2, C1`: the fit converged, but these parameters have no standard error, or one above 100 %. Their
  values mean nothing, although the curve may be good: hold them fixed at known values, use a simpler circuit, or measure a wider range of frequencies;
* `iteration limit reached`: the fit did not finish; raise *Max iterations* or improve the start values;
* `stopped: … not a minimum` (stalled): see *Running fits*;
* `singular system`: the parameters ticked cannot all be determined by the data; fix one or simplify the circuit;
* `all fitted parameters are at their limits`: check the limits in Settings;
* `zero sensitivity`: at their start values the fitted parameters do not change the curve at all, so the fit cannot move them. Give
  them values that show in the measured range, or hold them fixed.

After these, the message tells what the fits from [other start values](#running-fits) gave, when there were any.

A converged fit can still be a local minimum. The **misfit**, the rms of |Z − Zcalc|/|Z| over the unmasked points, says how far the
curve is from the points whatever the weights (with 1/|Z|² it is √(χ²w/N)). It is in the message of the
fit and in the Parameters panel. Above 5 % the mark of the dataset is a triangle and the message says so, also when the
fit converged (with measured σ, only when χ²red is above 4 as well): look at the residuals, and try other start values or
another circuit.

Compare the misfit with the **noise** of the points, given beside it: the scatter of the points themselves, found without a circuit, in the same measure. It
is the rms distance, relative to |Z|, of each point from the smooth curve through its neighbours (a polynomial in ln f through up to four
points on either side), corrected for the scatter of these neighbours. With the right circuit and the right minimum the misfit is about as large as the
noise. A misfit several times larger means that something systematic is left, as is usual with a simple circuit and real data. The noise needs at least 8
frequencies. On simulated spectra with 7 to 20 points per decade it was right within 30 % in more than 9 cases of 10 (within 15 % in 6 of 7 with 10 points per
decade); with fewer than 7 per decade it can be too large, by several times with 2 or 3. It only decides
whether a fit is tried a second time, and changes nothing else.

The exponent n of a CPE can be fitted up to 1.2, but a passive element cannot have n above 1: its phase would go beyond −90° and its
real part below 0. When a fit ends with n above 1 by more than twice its standard error, the message of the fit and a
*Note* in the Parameters panel say so: set the upper limit of n to 1 in Settings, or try another circuit (an inductance left out, for
example).

After a fit, *Show parameters* in the status bar opens the Parameters panel when the side panel shows something else.

A fit starts from the circuit typed in the Model tab, also when it was not applied yet; a code that cannot be used stops the
fit with a message. So does a number that was refused (a text that is not a number in the field of a parameter, an iteration limit or a limit of a
parameter that cannot be used): the fit waits until it is corrected, or until Esc puts back the value in use. After the fit
the keyboard focus is in the same field again.

---

## 7. Global fit

**Fit options tab → Mode → Global**, then *Fit* in the top bar (or F9): one fit of all selected datasets with one circuit. It needs two or more selected datasets, as the mode Series does: with fewer, the list shows Individual, and
a fit is an [individual one](#running-fits).
The program starts in the mode chosen last, and a project opens in the one in which it was saved. Each fitted parameter is

* **shared**: one value for all datasets (ticked *shared* in *Settings → Parameter limits*; the default, which is
  the LabVIEW behaviour), or
* **local**: one value per dataset (untick *shared*).

While the mode Global is in force, the Parameters panel shows a padlock before each fit tick: closed (grey) = shared, open (amber) = local;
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

Standard errors are those of a single fit (see [Statistics](#statistics)), with M and V of all the parameters of all the datasets together and the χ²red of all the
datasets (with measured σ in every dataset, max(1, χ²red)). A global fit in which every parameter is local therefore gives the
same values as single fits, but standard errors that can differ: each single fit has its own χ²red. One in which every parameter is shared gives the
values and the errors of a single fit of all the points together. A parameter
that ends on a limit gets none, but stays in JᵀJ for the others when the data determine it, as in a single fit (see above). A parameter that the data cannot
determine, local or shared (it has no effect, or cannot be told apart from another one), gets none either, and the message of the fit names it; the other standard errors
are not affected.

**Other start values.** A global fit can end in a wrong minimum as a single fit can, and it starts from more values that nobody looked at: those of every
dataset. With the **Thorough search** of the Fit options (ticked until you change it) the program therefore does more than the one fit:

1. The datasets are fitted one by one as a [series](#running-fits), beginning at the dataset shown in Parameters, with the fit ticks and the points of the
   global fit (by TRDL; by LM without bounds when that is the method chosen). Nothing of these fits is kept but their values.
2. The global fit is made from 10 sets of start values, side by side in the workers: the values given, which is the fit without the search; the results of the
   series; and 8 sets made from these results with every fitted value changed at random (by a factor of up to e; n, α and β by up to 0.05). In the last nine, a
   shared parameter starts from the median of its values in the datasets. These nine are candidates: they stop when χ² changes by less than 10⁻⁶ of its value
   in two iterations in a row (at *Min χ² step*, when that is larger). That tells a better minimum from a worse one, and a candidate in a worse valley
   does not creep on to the iteration limit.
3. The result from the values given stays, unless the χ²w of a candidate is lower by more than 10 χ²red (any lower χ²w, when the fit from the values given did
   not converge). The results of the series come before those from values changed at random. So the search never makes a global fit worse, and the values do not
   jump between minima that are as good as each other. A candidate that takes the place is then fitted to the end, with *Min χ² step*. Equal arcs are put in the
   order that they have in the start values of the dataset shown, in the same way in every dataset.

The message and the Parameters panel (*Other starts*) say what came out: `found from other start values (those given led to a χ² 2.5 times as large)` or
`no better fit from 9 other starts`. The random numbers are always the same ones, so the same fit gives the same result again. *Stop* ends the search at once, and the parameters stay
as they were. With the box not ticked, or with *Max iterations* at 30 or fewer, there is the one global fit from the values given.

On 90 simulated series of 8 spectra (two or three arcs with their n shared, or with R1 alone shared; 0.5 % noise; start values taken from the data of each
spectrum) the global fit from the values given ended in a wrong minimum 20 times (χ² more than 10 % above the best one), the one from the results of the series
once, and the search never; it replaced the result of 31 of the 90. On one thread it took 3 to 7 times as long as the one fit (0.2 to 0.8 s for these series); with
workers the ten global fits run at the same time, as many as fit in 1 GB of memory. The search does not find everything: see the large global fits in
[Sizes and limits](#sizes-and-limits).

---

## 8. Spectra

### Views (Spectra tab)

| View | x | y | Below |
|---|---|---|---|
| **Nyquist** | Zr | −Zi | — |
| **Zr** | f (log) | Zr | Residuals of Zr |
| **Zi** | f (log) | Zi | Residuals of Zi |
| **\|Z\|, θ** | f (log) | \|Z\| (log) | Phase θ = atan2(Zi, Zr), degrees or radians |
| **3D** | Zr or f | the datasets drawn, numbered from 1 in the order of the list | −Zi, Zr, Zi, model or differences (View selector) |

Residuals are $Z - Z^\text{calc}$, absolute (Ω) or relative (% of |Z|), set in Settings. The Nyquist plot
uses the same scale on both axes unless unticked in Settings; both axes then also share their grid step and power of ten,
so the grid cells are square. A log axis spanning only a few decades is labelled at 1, 2 and 5 × 10ⁿ. *Square* (plot *Options* menu or Settings) makes its frame
and the saved image square, so that with the same scale both axes span the same range. Large selections are thinned out evenly for drawing
(*Datasets drawn at most*, Settings); fits always use all datasets.

The 2D plot toolbar holds, after the plot views, the scale source (**Scale to data**, the default, **Scale to
model** or **Scale to both**), the **Options** menu and **Save PNG**. The Options menu has on/off items, ticked while
on, and the commands of the plot shown; items that do not apply are left out:

| Item | Plots | |
|---|---|---|
| Autoscale | all 2D | on/off, see below |
| Square | Nyquist | on/off, square frame and saved image |
| Plot labels | Nyquist | on/off, on by default: shows the legend with the names of the curves (datasets, fit, contributions); off hides only the names, also in the saved image |
| Contributions | all 2D (none on the phase) | on/off, the same setting as *Show contributions* in the Model tab (see [What is drawn](#what-is-drawn)) |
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
  chosen after the zoom. If only the points of the lower plot have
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

The legend is in the corner where it covers no point, at the top right when there is room. It holds at most 24 names, and fewer when it would cover points
everywhere (at least 4); its last line counts the others (“+36 more”), which *Show or hide series…* lists too. It does not move while you zoom. Click a legend entry to hide or show it; double-click the plot to show everything again. This changes only the
drawing: a hidden dataset stays selected, and fits and commands still act on it. To
see the points under the legend of the Nyquist plot, turn off *Plot labels* (plot *Options* menu, on by default, saved
with the settings): the legend goes, the curves stay, and *Show or hide series…* still hides and shows them. The entries
are:

* **Data**: the measured points of each dataset (its legend entry hides only these points).
* **Fit** or **Model**: the model curves with the current parameters, one legend entry for all datasets. It is *Fit* when every
  dataset drawn has been fitted and no value was changed since, else *Model*.
* **Contributions** (Nyquist, Zr, Zi, |Z|; switched on with *Show contributions* in the Model tab, *Contributions* in the
  plot *Options* menu, or `contrib`): the parts of the top-level series chain, dashed, each in its colour, for the
  dataset shown in Parameters (the first one drawn when that one is not drawn). They add up exactly: $Z = \sum_\text{parts} Z_\text{part}$. On the Zr and Zi plots each part
  is drawn as is. On the |Z| plot each part is drawn as its own |Z_k|: these do not add up to |Z| (the parts add as
  complex numbers), but show which part dominates at each frequency; they never set the axis limits. The phase plot has
  none, since the phase of one part alone says nothing about the phase of the whole. On the Nyquist plot the model curve takes, at each frequency, the colour of the part with the
  largest |Zi|, and each part is drawn alone, shifted along Zr as if the relaxations were separate (series
  resistances as thick segments on the axis). Because the parts add as complex numbers at the same frequency, these
  shifted arcs do not add up to the model curve where the relaxations overlap. *Stacked contributions* (plot *Options*
  menu, shown while contributions are on, off by default) draws the running sums instead: the series resistances,
  then $Z_1$, $Z_1 + Z_2$, … with the parts taken from the highest characteristic frequency down, each curve in the
  colour of the part it adds. The last sum is the model curve. It changes only the Nyquist plot. The circuit drawing can use the same colours. Hiding a part
  from the legend also takes its colour off the Nyquist model curve; hiding the dataset hides only its points.

* **±10 % band**: while the mouse is on a row of the Parameters tab, or the row has the keyboard focus, the plot
  shown (any 2D plot of the Spectra tab) adds the model curve of the dataset shown in Parameters (of the first one drawn when that one is
  not drawn, as for the contributions) with that parameter at 0.9
  (dotted) and 1.1 (dashed) times its value, with the region between them faintly filled. They show where, and in
  which direction, the parameter moves the curve, for any circuit, and do not change the axis limits.

Any combination works: data with contributions and no fit curve, contributions alone, and so on. Hidden entries
reappear when the datasets drawn or the circuit change. Reports always include data and model curve.

### Frequency labels

*Label frequency…* (or `label>>1k`) labels the point nearest to that frequency, masked or not, in every selected
dataset on the Nyquist plot; with *Click labels a point*, clicking a point adds or removes its label. *Clear labels*
removes them. Turning off *Frequency labels* (plot *Options* menu, on by default, saved with the settings) hides them
without removing them; adding a label turns it on again. A label that would cover another label, the dot of another or
the legend moves to the nearest free place, with a thin line to its dot when it is not beside it; so do the peak labels of the DRT.

### Mouse

Drag to zoom on a rectangle (a thin box zooms one axis only; on the Nyquist plot with *Same scale on both Nyquist
axes* on, both axes by the same factor), Shift-drag or right-drag to pan, wheel to zoom, double-click to autoscale and
show all hidden entries. A legend click hides or shows a series; on the Zr, Zi and |Z|, θ views it does so on
both plots of the view. Hovering a point shows its frequency, values and the model values.

### Save PNG

*Save PNG*, above the plot, or *File → Save plot as PNG* saves the current plot, with its residual plot, also in the 3D view and the DRT tab. In **light mode** the picture is made for a publication: white background,
black axes with tick marks, Arial, no grid, 2400 pixels wide, marked as 600 dpi (10 cm wide in a document). It has the axis limits, the series and the legend of the plot on screen,
and about its proportions; a mouse over the plot leaves nothing in it. In **dark mode** the picture has the colours of the screen, for slides with a dark background. The button
next to Settings switches between light and dark.

### Masked points

*Data → Mask points in the current view* masks the unmasked points inside the visible rectangle of the plot on
screen (any 2D plot of the Spectra tab); zoom on the points first. In a view with two plots, the plot zoomed, panned or
clicked last counts (a click on the legend does not), so an outlier can be masked from the residual plot. *Unmask
selected datasets* brings the points back.

This command, like *Delete points in the current view*, acts on every selected dataset, also on one that the plot does
not draw because it is hidden in the legend or left out by *Datasets drawn at most* (Settings). The message says how many
points of such datasets were in the view. To spare a dataset, take it out of the selection.

Masking, unmasking and deleting points clear the fit results of the datasets whose points change. After a global fit
they also clear those of the other datasets of that fit, selected or not, because its standard errors and χ²red come from the points of
all its datasets; the message says for how many. *Add random noise* and *Negate Zi* do the same.

Masks apply to fits only: a masked point is left out of every fit, and everything else uses it. *Settings → Analysis →
Analyses leave out masked points* changes that for the DRT, the Kramers–Kronig test, Z-HIT, spline, smooth and average
(a masked outlier then no longer enters them; in an average, a point masked in every dataset keeps the mean of all, and stays masked).

* **Plots**: masked points stay on the plots, hollow. They do not count for autoscale, and the 3D view
  does not draw them (both are display only).
* **DRT, Z-HIT, the Kramers–Kronig test, average, spline and smooth** use masked points. Z-HIT still reports a real gap
  in the frequencies, for example after points are deleted.
* **Save data** writes every point, with a `masked` column (1 = masked) when a point of one of the saved datasets is masked: the column then stands in
  the block of every dataset. Reading the file back with *Table with column headers* restores the masks.
* **Frequency labels** can sit on masked points: masking a labelled point leaves its label in place.
* **Delete points in the current view** removes every point in view, masked or not (Undo brings them back); the confirmation
  says how many of them are masked, and how many belong to datasets the plot does not draw.

---

## 9. Distribution of relaxation times (DRT)

The **DRT** tab shows the distributions of the selected datasets (at most 12, or *Datasets drawn at most* in Settings
when that is lower); the spectrum, residuals and peaks shown are those of the dataset shown in
Parameters (the one browsed to with ← →, or else the first selected). Gold takes about a second for each dataset: that one
is drawn first and the others follow one by one, computed in the workers; while a fit or another task runs they wait for it to end.
The DRT needs at least 6 distinct frequencies.

### Model

$$Z(\omega) = R_\infty + R_\text{pol}\int_{-\infty}^{\infty} \frac{g(\tau)}{1 + j\omega\tau}\,d\ln\tau, \qquad \int g(\tau)\,d\ln\tau = 1$$

* $R_\infty$ is fitted together with g: one more unknown (≥ 0, not regularised) of the same least squares;
  $R_\text{pol}$ is the area of the fitted distribution. With Zi alone, $R_\infty$ is the mean of what remains of Zr,
  each point weighted by 1/|Z|² as in the fit.
  (Yappari 5.1 took $R_\infty$ = Zr at the highest frequency, too high when the high-frequency arc is not complete,
  the missing part showing up as extra peaks.)
* τ is log-spaced over $1/\omega_\text{max} … 1/\omega_\text{min}$ with the density of the data, at least 10 points
  per decade (so gaps in the frequencies leave no holes in g) and at most 20 (the cost grows as the cube of the
  number of τ values, so dense sweeps stay fast). Masked points are used.
* Discretised, the problem is $A\,x = y$, where y holds the chosen parts of Z, and x $R_\infty$ and g in units of the
  span of Zr (Zr at the lowest minus Zr at the highest frequency, close to $R_\text{pol}$). Each row is divided by |Z| of its
  point: every frequency counts by its relative error, as in a fit with the weight $1/|Z|^2$, because the errors of a measurement are
  a part of |Z|. So λ has the same meaning for a small and a large impedance or $R_\infty$: it follows the noise.
  (Up to version 1.87 the rows were not divided by |Z|, and the few largest values decided alone. In simulated spectra of two R‖C arcs of
  about 1000 Ω with $R_\infty$ = 10 Ω and 0.2 % noise, $R_\infty$ was wrong by 4.6 %, and is now by 0.1 %; a fast arc of 20 Ω beside one of
  1000 Ω was wrong by 1.1 %, and is now by 0.1 %. The λ of an older result does not give the same smoothing now.)

### Toolbar

* **Method**:
  * **Tikhonov (NNLS)**: $\min_g \lVert A g - y\rVert^2 + \lambda^2\lVert g\rVert^2$ with $g \ge 0$
    (active-set non-negative least squares, Bro & De Jong).
  * **Gold**: multiplicative deconvolution of the non-negative system; the number of iterations regularises
    (50 000 by default, 100 to 100 000 with the slider; fewer = smoother).
* **Data**: Zr and Zi, Zi only or Zr only.
* **λ** (or iterations for Gold): slider, value and **Search λ…** (see below). Larger λ = smoother g, larger misfit. The slider spans λ = 10⁻⁶ … 1
  (Gold: 100 … 100 000 iterations); a value typed outside it (λ from 10⁻¹² to 10³, Gold from 1 iteration) widens it.
* **Auto** (on by default, Tikhonov only): λ is chosen for each dataset from its data, the value that *Search λ* suggests for it; the slider and the
  value show that of the dataset shown in Parameters. A λ set with the slider, typed or taken from the search applies to every dataset
  and turns Auto off; when you clear the box, the λ shown stays and applies to all.
* **Show**: g (distribution, normalised to an area of 1 over ln τ, so without a unit; $R_\text{pol}\,g$ is in Ω), Spectrum (measured and rebuilt Zr, −Zi),
  Residuals (Zr − Zr drt and Zi − Zi drt, signed, absolute or % of |Z| as the *Residuals* setting says), Peaks (table).
* **Axis**: frequency (g placed at $f = 1/(2\pi\tau)$) or time constant (spectra placed at $\tau = 1/(2\pi f)$), for all
  views, so the peaks of g line up with the features of the spectra.
* **Autoscale**, and on the right **Save DRT** and **Save PNG** (the view shown; with the *Peaks* table shown, which is no plot, the picture holds the plots
  that were opened before it, one above the other, and a message asks for a plot view when none was opened yet).

Under the toolbar, in every view, a line gives the misfit, the λ used, $R_\infty$, $R_\text{pol}$ and the number of peaks of the
dataset shown in Parameters. When g shows several distributions, it says that the spectrum, residuals and peaks are
those of that one. It also says when selected datasets are left out because only so many are drawn at once, and names
those of the datasets computed whose DRT is not possible, with the reason.

A warning under that line, also written to the Log by *Save DRT* and by *Save data* with the DRT, says when the numbers must not be trusted:

* **a misfit above 5 %**: the distribution does not describe the data. A blocking electrode (−Zi that goes on growing at low frequency)
  cannot be described by RC elements at all: its Rpol and peaks are meaningless;
* **more than 10 % of Rpol in the last half decade of τ**: an arc or a diffusion goes on below the lowest frequency. In 1040
  simulated spectra of two arcs, the slow one measured to its end or only in part, Rpol was then wrong by 14 % (median); when that part was below 6 %,
  by 0.2 %, but it can still be far off when most of a slow arc is missing (the next point). The same in the **first** half decade: an arc goes on above the highest frequency, and R∞ and Rpol share it wrongly;
* **−Zi that rises again towards the lowest frequency** (told when the rule before did not warn already): a slow arc, a diffusion or a blocking electrode of which only the first part was measured. The
  distribution then describes the part measured, with a small misfit, and Rpol leaves out the rest: 70 Ω instead of 140 Ω, for example. Of the 340
  simulated spectra (0.1 to 1 % noise) with Rpol wrong by more than 5 %, the two rules together warned of 318, the first one alone of 256; of the 347 whose slow arc was measured to
  its end, of none. At the
  high-frequency end an arc of which only a part was measured often cannot be recognised: it looks like a larger R∞;
* **inductive points** (see [Inductive data and DRT](#inductive-data-and-drt)).

### Choosing λ: Auto and Search λ

Too small a λ turns the noise into peaks, too large a λ merges arcs. In 40 simulated spectra of two arcs, λ = 0.001 gave the right number of peaks (those of more than
5 % of $R_\text{pol}$) in 19 with 0.1 % noise and in 10, 5 and 6 with 0.3, 1 and 3 %; the suggested λ, about 0.01, 0.03, 0.06 and 0.1 at these four levels of noise, gave it in 40, 39, 39 and 34.
So *Auto* is on by default.

*Search λ…* shows how the value is found. It scans λ from 10⁻⁶ to 1 (or Gold iterations from 100 to 50 000) and plots the rms misfit of the DRT and a re–im cross-validation (Zr predicted by a DRT
of Zi alone, its R∞ the weighted mean of what remains of Zr, compared with the measured Zr, for information). The suggested value is the strongest regularisation
whose misfit stays within 5 % (and 0.05 percentage point) of the best one: the elbow where more smoothing starts to
cost accuracy. Click the plot to choose another value. The value chosen is used for every distribution drawn, for
*Save DRT* and for the DRT columns of *Save data*, and turns *Auto* off. With *Auto*, each dataset has its own λ in all of these.

### Peaks

For each peak of g: $f = 1/(2\pi\tau)$, $\tau = \exp(\text{g-weighted mean of } \ln\tau)$,
$R = R_\text{pol} \times \text{area of the peak}$, $C = \tau / R$ (in Ω and F), and the
fraction of $R_\text{pol}$. Useful as start
values: each peak is roughly one R‖C (or R‖Q) element. The line under the toolbar gives $R_\infty$, $R_\text{pol}$
and the misfit; the line below the table says how $R_\infty$ was found and gives the grid size.
The g plot marks the same peaks on the curve of the dataset shown in Parameters: a dot on g at the τ of the peak, a dashed
line down to the axis, and the frequency of the peak (its τ, on the τ axis), as in the table; a ? after it marks a peak below 5 % of $R_\text{pol}$.

A peak is a stretch of g above 0.1 % of its maximum, split at the low points between its humps: two neighbouring
maxima are separate peaks when g between them falls below 75 % of the lower one, so overlapping arcs give one peak each (two equal R‖C three
times apart in τ with up to 0.3 % noise and the suggested λ, four to five times apart with 1 % noise), while a shallower dip is taken as a wiggle of one peak. Peaks with
less than 0.2 % of $R_\text{pol}$ are left out. A **?** marks a peak with less than 5 % of $R_\text{pol}$, in the table and on the plot: such a peak can be
false. Simulated spectra of two arcs (0.1 to 3 % noise, the suggested λ) gave up to 9 peaks: noise and the wide arc of a Q add
some, usually with about 1 % of $R_\text{pol}$ each and rarely above 3 %. A smaller λ gives more of them.

### Save DRT

Computes every selected dataset with the current settings, in parallel Web Workers, and saves a text file (*Stop* in the status bar ends a long run; no file is written then): a summary line per dataset
(name, λ or iterations, $R_\infty$, $R_\text{pol}$, misfit, and f, R, C of each peak), then each distribution, rebuilt spectrum
and peak list, with the units in the headings.
`g(tau)` has no unit: its area over ln τ is 1, and $R_\text{pol}$ is its scale. Read with *Auto*, the file gives the measured spectra it
contains.

### Inductive data and DRT

The DRT in Yappari calculates a real, non-negative distribution $g(\tau) \ge 0$ using a series resistive-capacitive ($RC$) Voigt kernel. If the measured spectrum contains inductive features (such as high-frequency lead/cable inductance or low-frequency inductive loops from intermediate adsorption, pitting or dissolution), leave these points out to avoid distortion of $R_\infty$ and capacitive relaxation peaks: delete them, or turn on
*Analyses leave out masked points* (Settings tab, Analysis) and mask them. With that setting off, which is the default,
masks apply to circuit fits only and the DRT uses every point. For full-spectrum validation of data that include inductive behaviour, use the **Kramers–Kronig test** (Lin-KK, *Analysis menu*), which explicitly supports inductive branches ($j\omega L$).

---

## 10. Z-HIT

*Analysis → Z-HIT of selected datasets* (or `zhit`) checks the consistency of a spectrum (Kramers–Kronig type): ln|Z|
is rebuilt from the phase φ and compared with the measured |Z|. Large selections are computed one dataset at a time, with the progress
bar and *Stop*, after which no dataset is added.

$$\ln\lvert Z(\omega_0)\rvert = C + \frac{2}{\pi}\int^{\omega_0}\varphi\,d\ln\omega - \frac{\pi}{6}\varphi' - \frac{\pi^3}{360}\varphi''' - \frac{\pi^5}{15120}\varphi^{(5)} - \frac{\pi^7}{604800}\varphi^{(7)}$$

Derivatives are with respect to ln ω; phase is in radians. The phase is first unwrapped: going up in frequency,
2π is added or subtracted where it jumps by more than π, so a phase crossing ±180° (Zr < 0) stays continuous;
ordinary spectra (Zr > 0) are not changed. It is then interpolated on a uniform ln ω
grid (natural cubic spline, at least 10 points per decade); the integral is that of the spline. By default, local degree-5 polynomial fits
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
reconstruction; the original dataset remains available alongside it. The Log reports the number of
checked versus total distinct-frequency points, RMS deviation, and the largest absolute deviation with its
frequency, once for the middle of the range and once for its first and last decade: there it is nearly always the largest (in 200 of 200 simulated
spectra), from the method itself, so judge the data by the middle. The deviation is `measured |Z| / reconstructed |Z| - 1`; RMS and maximum use checked points only.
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
  1/C enter linearly: they come from one linear least-squares fit of the relative errors (each row is divided by |Z| of its point, as in a
  fit with the weight 1/|Z|²; Householder QR with column
  pivoting), without start values or iterations. Each term is causal, linear and stable whatever its sign, so
  $Z_\text{KK}$ obeys the Kramers–Kronig relations for any values; negative $R_k$ are allowed.
* L takes up lead inductance and relaxations faster than $\tau_1$; C takes up blocking (capacitive) behaviour and
  relaxations slower than $\tau_M$.
* **Number of RC elements**: the fit is made for M = 1 … min(50, N − 2), N distinct frequencies, and the smallest M whose
  rms residual stays within 10 % (and 0.1 percentage point) of the best one is kept: the elbow where more elements stop
  improving the fit, the same rule as the λ suggestion of the DRT. `kk>>M` uses M elements instead (1 to N − 2).
* **Residuals**, relative to the measured modulus: $\Delta_\text{re} = (Z_r - Z_{r,\text{KK}})/\lvert Z\rvert$ and
  $\Delta_\text{im} = (Z_i - Z_{i,\text{KK}})/\lvert Z\rvert$.

**Output**

New `kk_…` datasets hold $Z_\text{KK}$ at the distinct measured frequencies, with the parameters of the original; they
are selected together with the originals, so every plot compares the two. The Log gives, for each dataset, M, the rms of
$\Delta_\text{re}$ and of $\Delta_\text{im}$, and the largest $\lvert Z - Z_\text{KK}\rvert/\lvert Z\rvert$ with its
frequency. Masked points are used (masks apply only to circuit fits) and duplicate frequencies are averaged; gaps in the
frequencies need no special treatment. A dataset needs at least 6 distinct frequencies, finite and positive, and a
finite, nonzero |Z|. Large selections are computed in slices, with the progress bar and *Stop* (nothing is added then).

**Interpretation**

Residuals at the noise level, scattered around zero, mean the spectrum is consistent with a linear, causal and stable
system. Larger residuals, or residuals with a trend, often at low frequency where a sweep spends most of its time, point
to drift, non-linearity or instrument artefacts. Simulated spectra without noise give rms residuals of 0.13 % or less
with 3 points per decade and more, but 1 to 12 % with 1.5 or 2, so a message says when a dataset has fewer than 3. With noise the residuals are about 20 % below it, as the elements follow a part of it. Like Z-HIT, this is a consistency check, **not a pass/fail proof**: many elements can follow part of a small
drift, and a spectrum cut off in the middle of a relaxation can leave larger residuals at its ends.

**For code callers**

`Y.kk.run(ds, options)` (`js/core/kk.js`) accepts `M` (fixed number of RC elements), `maxM` (50, the largest automatic
M), `cap` (true; false leaves out the series capacitance), `fit` (`'complex'`, the default; `'real'`: $R_0$ and the
$R_k$ from Zr alone, then L and C from what remains of Zi; `'imag'`: the $R_k$, L and C from Zi alone, then $R_0$ from
Zr; these are Boukamp's transform tests, where the part not fitted is predicted) and `c`, for Schönleber's criterion
instead of the elbow: M grows until $\mu = 1 - \sum_{R_k<0}\lvert R_k\rvert / \sum_{R_k\ge 0}\lvert R_k\rvert \le c$
(0.85 in the paper). The μ criterion can stop at a very small M, when the time constants fall between sharp relaxations
or when the spectrum needs negative $R_k$ (inductive loops, series C or L), which is why it is not the default. The
result holds `f`, `zr`, `zi`, `perDecade`, `resRe`, `resIm`, `dev`, `rmsRe`, `rmsIm`, `rms`, `max`, `fmax`, `chi2ps` (Boukamp's
pseudo χ², $\sum(\Delta_\text{re}^2 + \Delta_\text{im}^2)$), `M`, `mu`, `tau`, `R`, `R0`, `L` and `C`.

B. A. Boukamp, *J. Electrochem. Soc.* **142** (1995) 1885; M. Schönleber, D. Klotz, E. Ivers-Tiffée,
*Electrochim. Acta* **131** (2014) 20.

---

## 12. Data operations

All act on the selected datasets (Data menu, or the command line).

| Operation | Effect |
|---|---|
| **Correct unit of Z** | See [below](#correct-the-unit-of-z). |
| **Negate Zi** | $Z_i \to -Z_i$ (files written with the opposite sign convention). |
| **Add random noise** | Uniform noise in ±x % of \|Z\| added to Zr and Zi, Zr only or Zi only; or ±x % of each frequency added to f (tests; x below 100 %, so that the frequencies stay positive). A dataset with measured standard deviations of Z gets larger ones, √(σ² + (x % of \|Z\|)²/3): the uniform noise has a standard deviation of x/√3 % of \|Z\|. |
| **Spline to a log frequency grid** | New datasets (a selected dataset with fewer than 3 frequencies is left out, and named): natural cubic spline of Zr and Zi versus log f, on n log-spaced frequencies. Masked points are used. Points closer than 2 % of the median log-frequency spacing are averaged first. |
| **Smooth (Savitzky–Golay)** | New datasets (a selected dataset with fewer than 3 points is left out, and named): least-squares polynomial of degree d in ln f on 2s + 1 neighbours, so a missing point or unevenly spaced frequencies do no harm; windows are shifted at the ends instead of shrunk. Masked points are used. The dialog starts with s = 2 and d = 2, and tells how many points per decade the selected data have: with p of them the window spans 2s/p decades. A window much wider than half a decade flattens the arcs, and pays only for noisy data (with 10 points per decade, s = 5 brings the points nearer to the true curve only when their noise is 1 % or more; s = 2 does so at every noise). Smoothing that takes away noise alone moves the points by less than their [noise](#end-of-a-fit): when the smoothed curve lies farther from them than 1.5 times that noise (and 0.1 %, rms relative to \|Z\|), the message names the dataset and the two values (for several such datasets their names, at most three, and the largest distance), and says to take fewer points or a higher degree. A dataset with fewer than 8 frequencies has no noise to compare with, and gets no such message. |
| **Average selected datasets** | New dataset: point-by-point mean, masked points included; all datasets must have the same frequencies. A point masked in every dataset is masked in the average. The average also has the standard deviations of the mean of Zr and of Zi, from the scatter of the datasets: they are its error bars, are saved with the data, and serve as weights with *Settings → Use measured standard deviations as weights*. From 11 datasets on they are s/√n of each frequency alone. With fewer, a deviation from so few values is itself uncertain (that of 3 values by half), and as weights 1/σ² such numbers would give a few points nearly all the weight: the variance, relative to \|Z\|², is then that of the neighbouring frequencies together, as many as give 10 degrees of freedom (5 frequencies for 3 datasets, 11 for 2), scaled with \|Z\| of the point. So the error bars change smoothly along the spectrum, and a point at which the datasets happen to agree, or which has one value only, has one too; from two or three datasets they stay rough estimates. Datasets that are copies of each other give none. |
| **Simulate spectrum** | New dataset from the circuit and the values of the dataset shown, which it keeps as its own parameters; frequencies from *Settings → Simulation* (the start and end must differ). |
| **Mask / Unmask / Delete points** | See [Masked points](#masked-points). |
| **Delete selected datasets** | At once, without a question: *Undo* appears next to the status message for 10 s (later: Data → Undo the last command, or *Restore* in the Log). Only when no restore point can be kept (datasets of more than 256 MB) does the program ask first. |

Dataset list: click to select, Ctrl+click to add one, Shift+click for a range, Ctrl+A for all; Delete removes; F2
or double-click renames; drag to reorder. `select>>text` selects by name (regular expressions work).
With two datasets or more, **← →** above the list select the previous or next dataset alone, so you can watch a spectrum change along a series. With several
selected, → starts at the first of them and ← at the last. Turn *Autoscale* off (*Options* of the plot) to keep the same axes from one to the next.

### Correct the unit of Z

*Data → Correct unit of Z…* acts on all selected datasets at once. It is for a file that names no unit, or a wrong one, and for a wrong area.
The result is always in Ω.

| Field | Meaning |
|---|---|
| Unit of the values read | The unit in which the numbers stand in the file. The choice always refers to the numbers of the file, so it can be changed again: kΩ and later Ω gives the numbers of the file. The list has Ω, kΩ, MΩ, mΩ and µΩ, the first four also ·cm² and ·cm, Ω·m² and Ω·m; for another one, choose the same unit without its prefix and a correction factor (nΩ: Ω and the factor 1e-9). |
| Electrode area A | In cm², for the units with an area or a length. Z in Ω is Z in Ω·cm² / A. |
| Thickness L | In cm, for the units with a length. Z in Ω is Z in Ω·cm × L / A. |
| Correction factor k | Z in Ω is multiplied by k; 1 is no correction. |

When the selected datasets have different areas, thicknesses or factors, each keeps its own unless you choose *The same for all*. So a wrong unit
can be corrected for all of them at once.

What changes with Z:

* **Standard deviations and parameters** are converted, so the model still goes through the points: R, L and A_w are multiplied by the same factor
  as Z, C and Q are divided by it, and n, τ, B, α and β stay.
* **χ²w and χ²red** are converted too. Fit results are cleared when Zr and Zi change by two different factors, and, after a global fit, when not
  all of its datasets are corrected by the same factor: the shared parameters are then no longer the same in all of them. The results of its
  datasets outside the selection go as well, and the message says how many.
* **The DRT** is computed again.
* **The limits stay**: a limit of 50 Ω is 50 Ω. A message says when parameters are now outside their limits.
* **The plots** take new limits when the values change.

---

## 13. Saving

| Item | Content |
|---|---|
| **Save parameters of selected** | Tab-separated: one line per dataset with the correction factor of Z (`correction_factor`, only when a dataset has one; the values include it), the misfit (`misfit_rms`, relative to \|Z\|: 0.01 is 1 %), R², χ²w, χ²red, value and SE % of each parameter, whose heading names its unit (`R1/Ohm`, `C1/F`); a dataset name that a spreadsheet would take for a formula (it begins with =, +, - or @) has an apostrophe before it, here and in *Save DRT*; and a `note` when the result must be read with care: the curve is far from the points, the fit did not converge, a parameter at a limit or not determined by the data, an n above 1, or no fit result. Lines that begin with # above the table give the circuit and the method, say what the columns are and which unit χ² has, and give the formulas to convert the data, the parameters and the errors to Ω·cm² or Ω·cm. Yappari JS does not read this file back. |
| **Decimal mark** | The parameters, data and DRT text files write numbers with the *Local* mark (the one the browser's language uses), a point or a comma: *Settings → Data files*, and also in the *Save data* dialog. With the comma separator they are always points. |
| **Save data of selected…** | Measured and/or model Zr, Zi (and σ when present), one block per dataset, chosen separator, the unit in every heading ([layout](#layout-of-the-save-data-file)); masked points included, marked in a `masked` column. **Contributions** (off by default) adds `partK_Zr/Ohm`, `partK_Zi/Ohm` (at the row's frequency) for each part in series of the circuit (named on a `#contributions` line); values below 10⁻⁹ of the part's largest \|Z\| are written as 0. These columns are ignored when reading. Read back with *Auto*, the `Yappari_JS.xml` preset or *Table with column headers*, with names, units, σ, the correction factor and masks; a file with the model values only reads back as data. |
| **Report of selected datasets** | HTML: misfit, noise of the points and statistics, with a note when the curve is far from the points, the fit did not converge, a parameter is at a limit or not determined by the data, or an n is above 1; how the values of the file became Ω, the formulas to convert the data, the parameters and the errors to Ω·cm² or Ω·cm, parameters with their units, C and the peak frequency of each R‖Q, and six plots per dataset (Nyquist, Zr, Zi with residuals, \|Z\|, phase). Up to 30 datasets it opens in a new tab; otherwise it is downloaded (about 1000 datasets in one file at most). |
| **Save project** (Ctrl+S) | One JSON file with everything needed to go on, see [What a project holds](#what-a-project-holds). |
| **Save PNG** | *Save PNG* above the plot, or *File → Save plot as PNG*: the current plot; in light mode as a picture for a publication, white and 600 dpi: see [Save PNG](#save-png). |
| **Save DRT** | *Save DRT* in the DRT tab, or *Analysis → Save the DRT of selected datasets…*: see [Save DRT](#save-drt). |
| **Settings file** | *Settings → Save settings… / Load settings… / Reset settings*: the fit, data and plot settings, and the start values and limits of new elements. Its `units` name the unit of f (Hz) and of each start value and limit. A setting that the program does not know, or whose value is not valid, is not used, and a message names it. A file saved by version 1.84 or earlier is refused: enter its values in Settings and save them again. *Reset settings* keeps the light or dark colours, and the start values and limits of new elements (these have a button of their own). |

The text files (parameters, data, DRT) write numbers with 9 significant digits, and units in plain letters: `Ohm`, `F`,
`F.s^(n-1)`. A project keeps all digits.

### Layout of the Save data file

```
#dataset name
#normalization factor k=2.00000000E+0
freq/Hz  Zr/Ohm  Zi/Ohm  sigma_Zr/Ohm  sigma_Zi/Ohm  Zr_calc/Ohm  Zi_calc/Ohm  masked
1.00000000E+4  5.00000000E+0  -5.00000000E-1  …
```

One such block per dataset, always in Ω. The `#normalization` line is there only for a dataset with a correction factor: its values are already
multiplied by it, and the factor can still be changed after reading (*Correct unit of Z*). The `_calc` columns are there with *Model Zr, Zi*, the σ columns when a dataset has σ (NaN where a point has none), and `masked` when a point is
masked; σ and `masked` stand in all blocks as soon as one of the saved datasets has them. *Contributions* adds a line `#contributions` with the name of each part and its columns; *DRT* adds a table
`#drt` after the block of each dataset. Both are left out when the file is read. A spreadsheet that saves the file as CSV adds empty
fields behind the line of the name, which are taken off again; so a name that itself ends with two or more separators (`a,,`) is written with its line in quotes.
It also writes only the digits that it shows (`1.23E+02`): such a file is read, with a message that its numbers have only 3 digits. Show more decimals before you save it there.

### What a project holds

One `.json` file with the numbers themselves, not links to the data files:

* **each dataset**: name; f, Zr and Zi in Hz and Ω; the unit in the file, with the area, the thickness and the correction factor used; σ; masked points; frequency labels; parameter
  values with their fit ticks (also those of elements removed from the circuit) and the fit statistics; colour and marker;
* **the circuit**, with the limits and the shared flags;
* **the settings** (also *Show contributions*, *Show values*, *Plot labels*, *Frequency labels* and the DRT choices), the start values and
  limits of new elements, and the mode (Individual, Series or Global);
* **the selection**, the dataset shown in Parameters, and the newest 5000 lines of the Log (without the *Restore* buttons).

Not in the project: zooms, DRT results (computed again), restore points, and what the browser alone keeps: the tick of the *Thorough search*,
[My definitions](#my-definitions), the last definition of *Custom format*, the tick *Keep recovery copies in this browser*, the history of the
command line, and the tab, the view of the DRT tab, the side panel and its width. The file names its units:

```
{ "format": "yappari-js-project", "version": 4, "program": …, "saved": …,
  "units": { "f": "Hz", "Z": "Ohm", "parameters": { "R1": "Ohm", "R2": "Ohm", "C1": "F" }, "elements": { "R": "Ohm", "C": "F", … } },
  "settings": …, "elements": …, "model": { "cdc": "R1(R2C1)", "limits": { "R1": { "min": 0.5, "max": 100 }, … }, "shared": … }, "fitMode": "single",
  "datasets": [ { "name": …, "read": { "unit": "kOhm.cm2", "k": [2000, 2000], "hand": false, "A": 0.5 },
                  "f": […], "zr": […], "zi": […], "mask": […], "sr": […], "si": […], "notes": …, "p": …, "fit": …, "stats": … } ], … }
```

`zr`, `zi`, `sr` and `si` are in Ω. `read` tells how they became Ω: the unit in the file, the two factors (Zr, Zi) from its numbers to Ω, whether the
unit was set by hand, the electrode area `A` in cm² and the thickness `L` in cm (for Ω·cm² and Ω·cm), the correction `factor` (part of `k`), and in `from`
whether the unit was fixed by the `format` of the file or by a `definition` (missing: named in the file, or in none). It is `null` for a dataset that
came from no file, unless *Correct unit of Z* gave it a correction factor: then it holds that factor, with `"unit": null`. `units.parameters` gives the unit of each parameter (also of removed elements). χ² (`chi2w`, `chi2red` in `stats`) has no unit with the
weights `mod2` and `sigma`, Ω with `mod`, and Ω² with `unit`.

A project in which a part is missing or damaged (a parameter, the limits …) is refused
with the name of that part, and nothing in memory changes. Only these parts may be missing: the frequency labels, the colours, the selection, the
dataset shown, the mode, the Log, the values of elements removed from the circuit, and what only informs or counts: `program`, `saved`, the units of
the parameters (`units.parameters`, `units.elements`), the number of the last simulated spectrum (`simulated`), and the list of global fits
(`globalFits`) when no dataset has the result of one.

A project of another `version` than 4 (saved by version 1.84 or earlier of the program, or by a later one with another format) is refused as well.
Open it in the version that saved it, save its data there with *Save data of selected…* (in the menu File or Data), and read that file here; when its headings give Z in
`Ohm.cm2` or `Ohm.cm`, with *File → Table with column headers*, which asks for the electrode area. The circuit can be copied as its code, from the
Model tab.

### Sizes and limits

**Files, datasets and points.** The program sets no maximum: read as many files as needed, together or one after the other; their spectra
go into one list, and one project holds them all.

**Size of a project.** The browser sets the limit, because a project is written and read as one text. In Chrome and Edge a text ends at
512 MB (536 870 888 characters). One project can therefore hold **about 8 million points**, or 5 million with σ. For spectra of 200 points with
the results of a fit of 11 parameters, that is **about 39 000 spectra**, or 24 000 with σ. This is for numbers with all their digits (about 60 characters for a
point, 105 with σ); with the 5 or 6 digits of usual files a point takes about half of that, and about 74 000 such spectra fit. The results of a fit add
about 1 kB to a dataset. A larger project is not saved, and a message says so: delete datasets that are not needed, or save several projects.
Firefox and Safari hold longer texts (not tested).

| Spectra of 200 points, with fit results | Size of the file | Save | Open | Memory of the page |
|---|---|---|---|---|
| 1000 | 13 MB | 0.1 s | 0.1 s | 0.3 GB |
| 5000 | 64 MB | 0.6 s | 0.4 s | 0.5 GB |
| 20 000 | 257 MB | 2.6 s | 1.5 s | 1.3 GB |
| 39 000 | 501 MB | 4.8 s | 2.6 s | 2.3 GB, 3.8 GB while saving |
| 39 000, numbers with 6 digits | 267 MB | 3.5 s | 2.2 s | 1.8 GB |

**Speed.** With 5000 of these spectra, all selected, every step tried (select, change the data, undo, save, open) took less than a second; with 39 000,
up to 5 seconds.

**Speed of fits.** For spectra of 200 points with the circuit of the demo (11 parameters), simulated from 500 to 860 °C, with the
[Thorough search](#running-fits) as the program starts, and without it:

| Fit | With the Thorough search | Without |
|---|---|---|
| 1000 spectra one by one, from start values near the solution | 32 s | 2.2 s |
| 10 000 such spectra | 319 s | 21 s |
| 1000 spectra one by one, from start values taken from the data | 34 s | 8.4 s |
| 1000 spectra as a series (only its first fit is searched) | 5.0 s | 4.7 s |
| Global fit of 24 spectra with 5 shared and 6 local parameters, all from the values of the first one | 7.4 s | 6.1 s, stopped at the iteration limit with a χ² 32 times as large |
| Global fit of 100 such spectra, all from the values of the first one | 8.8 s | 2.9 s, with a χ² 2.1 times as large |
| Global fit of 1000 such spectra, each from good values | 118 s | 27.5 s, the same result |
| Global fit of 1000 such spectra, all from the values of the first one | 391 s | 339 s; both stopped at the iteration limit, with a χ² 5 times that of the best minimum |

So the search costs most where the start values were good already: for start values that you know to be good the box can be unticked. It does not find
everything: in the last row neither fit came to the best minimum, which needs better start values.

Measured in Chromium on a desktop computer (Intel Core i7-12700, 12 workers).

| What | Limit |
|---|---|
| One data file | 512 MB in Chrome and Edge, as for a project; a larger file is refused with a message |
| One file of *Save data* or *Save DRT* | 512 MB in Chrome and Edge as well; a message says when it would be larger: save fewer datasets or columns at a time |
| Undo | 200 restore points and 256 MB for all of them, the oldest go first. With 1000 spectra of 200 points these are about 40 steps that change all the data, or 200 that change parameters; with 5000 spectra, 8 or 40. None when the datasets alone take more (about 43 000 spectra of 200 points, or 28 000 with σ): the Log says so, and Undo does nothing |
| Log | the newest 500 lines are shown, the newest 5000 kept for the project |
| Datasets drawn together | 60 (*Datasets drawn at most*, in Settings), with at most 24 names in a legend (fewer where it would cover points); up to 12 distributions in the DRT tab. Commands and fits act on the whole selection. |
| Points per spectrum | no limit for data that are read; *Simulate* and *Spline* make at most 100 000 |
| Smoothing | 1000 points on each side, degree 10 |
| Report | up to 30 datasets in a new tab, more in a file; about 1000 in one file, and a message says when it would be larger than 512 MB |
| Fit iterations | 65 535 |

### Recovery copies

Save the project to keep your work. For a browser or a computer that stops before that, the program keeps a copy of the project in the storage of the browser, on your computer: a few
seconds after a change, and when the page is hidden or closed. After a session that ended with unsaved changes the next start says so, and *File → Recovery copies…* lists the copies,
with their time, circuit and number of datasets. *Restore* opens one like a project (Undo brings back what was there); save it then, to keep it. The copies of the last 5 sessions are
kept, for 30 days at most. *Delete all copies…* removes them, and without the tick at *Keep recovery copies in this browser* none are made: choose this on a computer that others
use too. There is no copy of a project with more than 400 000 points, nor in a private window once it is closed; the copies do not replace a saved project, since deleting the data of the
browser deletes them too.

Closing the page asks for confirmation only when datasets, results or the circuit changed since the project was last saved or opened.

---

## 14. History, undo and the Log

Before every command or action that changes datasets, a **restore point** keeps the datasets (data, masks,
parameters, fit results, labels), the selection (with the dataset shown in the Parameters panel) and the circuit (with
its limits and *shared* flags). In the **Log** tab, the line of each such action has a *Restore* button that
brings back that state; a restore can itself be restored or undone. *Data → Undo the last command* (Ctrl+Z, or `undo`) goes back
one step at a time, and *Data → Redo* (Ctrl+Y, Ctrl+Shift+Z, or `redo`) does the step undone last again, until something else is changed. While a text
is typed in a field, Ctrl+Z takes back the typing, as in every program; once a parameter value, a limit or a start value is entered (Enter or Tab), Ctrl+Z undoes
that change. A setting has no restore point: in its field, Ctrl+Z stays with the text. A setting changed by hand ends the steps that *Redo* could do and that would change the settings. Steps of the mouse wheel or the arrow keys on one parameter that follow each other (less than 1.5 s
apart) share one restore point and one line of the Log.

An action that replaces the settings or the start values of new elements (opening a project, loading or resetting
settings, changing or resetting start values) has a restore point too: undoing it, or *Restore* on its line or
an earlier one, also brings back the settings or start values it replaced. For a project, the mode (Individual, Series or Global) and the Log that
is saved with the next project come back as well. A single setting changed by hand has none.

Restore points are incremental: the data of a dataset (f, Zr, Zi, masks, σ) are copied only when they differ from
the newest restore point that holds that dataset; otherwise that copy is shared. A fit or a parameter change therefore
costs a few kilobytes, and only actions that change data (noise, masks, deleted points, a corrected unit …) copy them.
Restore points live in memory, up to 200 of them and 256 MB with those for Redo (when there is no more room, the steps for Redo go first, then the oldest restore points; none is kept when the datasets alone take
more, and Undo then says that the last change cannot be undone), and are lost when the page is closed: *Save project* keeps a state in a file.

---

## 15. Settings reference

| Group | Setting | Default | Meaning |
|---|---|---|---|
| Fit | Method | TRDL | For individual fits, see [Methods](#methods) (also in the Fit options tab). A global fit uses Levenberg–Marquardt, bounded, or without bounds when that is chosen here. |
| | Weights | 1/\|Z\|² | See [Quantity minimised](#quantity-minimised) (also in the Fit options tab). |
| | Max iterations | 2500 | Integer from 1 to 65535 (u16 > 0), synchronized with the Fit options tab. For Nelder–Mead one iteration is n simplex steps. |
| | Min χ² step | 10⁻¹² | The fit stops when χ² changes by less than this fraction in two iterations in a row; Nelder–Mead stops when the values of χ² in its simplex differ by less (also in the Fit options tab). |
| Data files | Column separator | Detect automatically | 3-column files and saved data. |
| | Decimal mark of saved text files | Local | Local, point or comma; parameters, data and DRT files. |
| | Use measured standard deviations as weights | off | w = 1/σ² when the dataset has σ: from its file, or an average of repeated measurements. |
| Analysis | Analyses leave out masked points | off | DRT, Kramers–Kronig test, Z-HIT, spline, smooth and average ignore masked points; off: masks apply to circuit fits only. |
| Simulation | Start, end frequency, points | 10⁻³ Hz, 10⁶ Hz, 128 | Log-spaced grid for *Simulate spectrum*; positive frequencies, 2 to 100 000 points. |
| Plots | Datasets drawn at most | 60 | Larger selections are thinned out for drawing. |
| | Scale axes to | Scale to data | Or Scale to model / Scale to both; also in the 2D plot toolbar. |
| | Autoscale | on | Update limits automatically; zoom or pan turns it off, double-click turns it on. |
| | Same scale on both Nyquist axes | on | |
| | Square Nyquist plot | off | Square frame and saved image, also in the plot Options menu. |
| | Residuals | Relative, % of \|Z\| | Or absolute, in Ω. Relative residuals show what a fit with the default weight 1/\|Z\|² minimises. |
| | Phase unit | Degrees | Or radians. |
| Limits | Min, max, shared | per element | For the current circuit; *shared* is used by the global fit. |
| Start values | Value, min, max, fitted | per element | Used when an element is added; min below max, the value between them; stored in the browser; *Reset element values*. |

The table has the settings of the Settings tab. A settings file and a project also hold the choices that are made elsewhere, and reading one sets
them too: light or dark (`theme`), the view of the 3D plot, *Contributions* and *Stacked contributions*, *Plot labels*, *Frequency labels*, *Show values*,
and the choices of the DRT tab (method, data used, Auto, λ, Gold iterations, axis). `legendMax`, the most names in a legend (24), has no control: only an
edited file changes it. *Reset settings* brings all of these back to their first values except light or dark; the start values and limits of new
elements have a button of their own.

Settings read from a settings or project file, or kept by the browser, are checked the same way: a value of the wrong
type or outside its range (a non-positive frequency, more than 100 000 points, a DRT λ outside 10⁻¹² – 10³ or more than
100 000 Gold iterations, an unknown separator, theme or method) is not used; for a file, a message or the Log names it. Limits of the circuit that are not two
numbers with min below max fall back to those of the element when the browser kept them; a project with such limits is refused. Limits of the
circuit kept by the browser from version 1.78 or earlier, and start values and limits of new elements kept from version 1.79 or earlier, are
not used, and the Log says so once. Spline: 3 to 100 000 frequencies; smoothing: 1 to 1000
points on each side, degree 0 to 10. The fit statistics of a project keep only the fields a fit writes, each with its
type, and dataset names are one line (line breaks and tabs become spaces).

---

## 16. Command line

Type in the field at the bottom of the window, Enter to run, ↑/↓ for the history. Commands act on the selected
datasets. Numbers accept SI prefixes where a frequency is expected (`1k`, `2.5M`, `10m`).

| Command | Action |
|---|---|
| `rndz>>x`, `rndzr>>x`, `rndzi>>x` | Add uniform noise of ±x % of \|Z\| to Zr and Zi, Zr only, Zi only (1 % when x is left out) |
| `rndf>>x` | Noise of ±x % of each frequency (tests), x below 100 (1 % when x is left out) |
| `negate_zi` | Change the sign of Zi |
| `spline>>n` | New datasets on n log-spaced frequencies (128 when n is left out) |
| `smooth>>s&d` | Savitzky–Golay, s points on each side, degree d (2 and 2 when left out) |
| `average` | Mean of the selected datasets, with its standard deviations |
| `fit`, `globalfit` | Fit the selected datasets one by one, or together |
| `seriesfit` | Fit the selected datasets as a series: each one starts from the result of its neighbour in the list, beginning at the dataset shown in Parameters |
| `thorough` | Turn the *Thorough search* of the fits on or off (Fit options): on, every fit is also made from many other start values |
| `clone_all`, `clone_active` | Copy the parameters of the dataset shown in the Parameters panel to all, or to the selected datasets |
| `mask`, `unmask` | Mask the points of the selected datasets inside the current plot view, also of datasets hidden in the legend, or show them all again |
| `mask>>f1&f2` | Mask the points from frequency f1 to f2 (Hz; 1k, 2.5M, 10m allowed), whatever the plot shows |
| `simulate` | New dataset from the circuit and the parameters of the dataset shown |
| `select>>text` | Select the datasets whose name contains text (regular expressions work) |
| `label>>f`, `unlabel` | Label the point nearest to f on the Nyquist plot (1k, 2.5M, 10m allowed); remove the labels |
| `contrib` | Show or hide the contributions |
| `drt`, `drt_save`, `drt_search` | Show the DRT; save it; search the regularisation |
| `zhit` | Z-HIT check |
| `kk`, `kk>>M` | Kramers–Kronig test (Lin-KK); M RC elements, chosen automatically when omitted |
| `demo` | Add 24 simulated SOFC spectra (650 to 880 °C) with their circuit and values |
| `undo`, `redo` | Go back one step (repeat to go further), or do the step undone last again |
| `help` | The list of commands (also the **?** button) |

---

## 17. Mouse and keyboard

| Where | Action |
|---|---|
| Anywhere | F9 fit selected (Individual, Series or Global, as shown in the Fit options tab); Ctrl+S save project; both first take the value that is still being typed in a field, and F9 the circuit code typed; F9 does not fit when a number typed was refused; Ctrl+Z undo, Ctrl+Y or Ctrl+Shift+Z redo (in a text being typed, Ctrl+Z takes back the typing, and once a value is entered it undoes the change); a key held down acts once, except Undo and Redo; drop files to read them |
| Plots | Drag to zoom (a thin box: one axis only, or both by the same factor on an equal-scale Nyquist plot), Shift-drag or right-drag to pan, wheel to zoom, double-click to autoscale and show hidden series; point at a point for its values; click a point to label it (Nyquist, with “Click labels a point”) or to choose it (DRT λ search); click a legend entry to hide or show it, on both plots of the Zr, Zi and \|Z\|, θ views (or use Options ▸ Show or hide series…, or L with the plot focused, also on the DRT plots). 3D: drag to rotate, wheel to zoom, double-click to reset |
| Plots, touch screen | Drag with one finger to pan, two fingers to zoom and pan (side by side: the x axis only; one above the other: the y axis only; on an equal-scale Nyquist plot always both), tap a point for its values, tap a legend entry to hide or show it, double tap to autoscale. On a page that scrolls (phones), one finger scrolls it while the plot is autoscaled: zoom first, then pan. 3D: one finger rotates, two zoom, double tap resets |
| Plot with the focus (Tab) | Arrows pan (Shift: small steps); + and − zoom; x and y zoom in on one axis, X and Y zoom out (both axes on the Nyquist plot while “Same scale on both Nyquist axes” is on); 0 or Home autoscale and show hidden series; L lists the series to show or hide; . and , step through the points and show their values; Enter labels the point (Nyquist, with “Click labels a point”) or chooses it (DRT λ search); Esc leaves the points. 3D: arrows rotate (Shift: small steps), + and − zoom, 0 or Home reset |
| Parameter value | Mouse wheel or ↑/↓ change the value (the wheel over the row; in a list that scrolls, over the field of the value); Shift for larger steps, Alt or Ctrl for smaller ones; Enter applies a typed value (on an unchanged value, it gives the value shown to the other selected datasets), Esc puts back the value shown before, the wheel and ↑/↓ go on from a value typed but not entered; with the mouse on the row or the focus in it, the plot shows the model at 0.9 and 1.1 times the parameter, with the band between them |
| Parameters tab | ← → right of the dataset name: cycle through the selected datasets (selection kept), or select the previous/next dataset when one is selected |
| Datasets tab | ← → above the list: the previous or next dataset alone (from several selected, → goes to the first of them and ← to the last) |
| Dataset list | ↑/↓ select, Home/End the first or last, Ctrl+A all, Shift+click or Shift+↑/↓ (Shift+Home/End) range, Ctrl+click one more (keys: Ctrl+↑/↓ or Ctrl+Home/End move the cursor, Space or Ctrl+Space adds or removes its row), Delete, F2 or double-click to rename (Enter keeps the name, Esc cancels), drag or Alt+↑/↓ to reorder |
| Circuit drawing | Click to select, or → and ← next and previous element or group, ↑ the group around it, ↓ its first part; Delete or Backspace to remove, Ctrl+Z to undo, Ctrl+Y to redo, Esc to deselect |
| Templates list | ↑/↓ choose a template, Enter inserts it (a mouse pick inserts at once) |
| Tabs, plot views | ←/→ move between tabs (also those of the side panel), or between Nyquist, Zr, Zi, \|Z\|, θ and 3D, when one has the focus, Home/End to the first or last; Help, among the tabs, is a link: reach it with Tab, Enter opens the manual |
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
js/core/elements.js   element library: parameters, start values (from the data, at random), limits, Z(ω)
js/core/circuit.js    circuit code parser and printer, tree editing, compiler, vectorised evaluator
js/core/linalg.js     Cholesky solve and inverse
js/core/fit.js        weights, residuals, TRDL, LM (bounded / unbounded), Nelder–Mead, statistics, correlated parameters,
                      C and peak frequency of an R‖Q, fits from other start values (second try, Thorough search)
js/core/globalfit.js  global fit with shared and local parameters (block Levenberg–Marquardt), and its other start values for the Thorough search
js/core/dataops.js    adding noise, the noise of the points, Zi sign, correction factor, log spline, Savitzky–Golay, average with its standard
                      deviations, view selection
js/core/drt.js        DRT (Tikhonov NNLS, Gold, λ search, peaks), in the workers for many datasets, and Z-HIT
js/core/kk.js         Kramers–Kronig test (Lin-KK): linear least squares on a chain of RC elements
js/core/modelrank.js  Bayesian ranking (Laplace evidence, priors.txt parser, equivalent-circuit classes)
js/io/readers.js      3 columns, tables with headers, MFLI, ZView, VersaStudio, Gamry DTA, BioLogic MPT, Save data, XML definitions, format detection; units through Y.units
js/io/writers.js      data, parameters, DRT, project files and XML definitions, each with its units; downloads
js/state.js           datasets, the conversion of Z to Ω, selection, circuit, parameters, settings, event bus
js/history.js         restore points, undo, redo
js/workers.js         Web Worker pool built from a Blob (works from file://), main-thread fallback
js/ui/*.js            theme (reads style.css), plots (canvas 2D and 3D), schematic, Model tab, DRT tab, panels, dialogs, menus, report, model search
js/ui/recovery.js     unsaved changes, and the recovery copies in the storage of the browser (IndexedDB)
js/app.js             start-up, tabs, side panel, fit bar
catalog/              topology catalogues (models_1..7_elements.txt), literature priors (priors.txt) and the papers behind them (prior_sources.tsv);
                      bundle.js, a copy of the priors and of the circuits up to 5 elements for a page opened from disk;
                      summary.json, the number of circuits of each size, written by generate_models.py
papers/               papers on the methods, and that of Yappari
files/                example data files
config/definitions/   XML presets, index.json and schema documentation
script/               generate_models.py (series/parallel topology catalogue generator), mine_circuits.py (counts the circuits written
                      in open-access papers), build_priors.js (writes catalog/priors.txt from prior_sources.tsv; its first lines
                      come from priors_header.txt, and it writes bundle.js as well), build_bundle.js (writes catalog/bundle.js; run it after
                      changing priors.txt or a file of up to 5 elements by hand)
tests/                node tests/run_core_tests.js runs core, IO, DRT, Z-HIT and review-fix tests (also run_fix_tests.js and
                      run_io_tests.js);
                      run_units_tests.js covers units: spellings, tables, written files, projects, the commands and messages on units, and that
                      help.html says what the program does;
                      run_xml_tests.js, run_plot_tests.js, run_modelrank_tests.js, run_priors_tests.js, run_model_search_tests.js,
                      run_worker_search_tests.js cover XML presets, plot limits and masking, and model search;
                      run_search_tests.js covers the fits from other start values (second try, Thorough search, the search of a global
                      fit) and My definitions;
                      run_review9_tests.js, run_review10_tests.js, run_review11_tests.js, run_review12_tests.js,
                      run_review13_tests.js, run_review14_tests.js, run_review15_tests.js, run_review16_tests.js, run_review17_tests.js hold the tests of faults found
                      in reviews;
                      pool_rounds.js, xml_shim.js, browser_fixtures.py and browser_panels.py (panels, menus, the search from disk, recovery copies, Save PNG,
                      the Thorough search, My definitions; also runs alone) are
                      parts used by these tests;
                      python tests/browser_test.py [out_dir] drives index.html in headless Chromium (Playwright; the
                      model search from a web server of its own) and saves screenshots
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
node tests/run_search_tests.js
node tests/run_review9_tests.js
node tests/run_review10_tests.js
node tests/run_review11_tests.js
node tests/run_review12_tests.js
node tests/run_review13_tests.js
node tests/run_review14_tests.js
node tests/run_review15_tests.js
node tests/run_review16_tests.js
node tests/run_review17_tests.js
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
* Standard errors for all methods, and the strongly correlated parameters; global fit with shared and local parameters; parallel batch fits, and fits in series; fits
  from many other start values, against wrong minima.
* DRT with two methods (Tikhonov and Gold) and a λ search; Z-HIT; Kramers–Kronig test (Lin-KK); contributions of the parts in series; measured-error weights.
* JSON project files. Custom formats use a native XML schema with detection rules; Yappari 5.1 definitions are not read.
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

Select exactly one dataset and open **Analysis → Search models**. Choose a maximum of 1–7 elements (default **5**) and allowed types (R, C, L, Q and W are checked). Put `models_1_elements.txt` through `models_7_elements.txt` in `catalog/` next to `index.html`; extensionless names also work. Files up to the chosen maximum load automatically. Each nonempty line is a Boukamp circuit; lines beginning with `#` are ignored. The file number must match the circuit's element count. A page opened from disk (`file://`) may not read these files. It uses `catalog/bundle.js` instead, a copy of `priors.txt` and of the circuits with up to 5 elements, so the setup offers at most 5 elements and says why; for 6 and 7, serve the application over HTTP/HTTPS. After changing `priors.txt` or one of the files of up to 5 elements, run `node script/build_bundle.js` to bring the copy up to date.

The search also fits, before the catalogue and in both ranking modes, the circuits listed in `catalog/priors.txt` that the catalogue files do not contain, as long as all their elements are ticked. The shipped catalogue has only R, C, L, Q and W, so circuits with Wo, Ws, G or HN come only from this list. Listed circuits with more elements than the chosen maximum are fitted when **Also fit the circuits listed in catalog/priors.txt that have more elements than the maximum** is ticked (off by default). The counts under *How the ranking works* tell how many circuits were added.

**Leave out circuits with a C or Q directly in series or in parallel with another C or Q** (ticked by default) takes those circuits out of the search before anything is fitted: for instance `(R1Q1[Q2Q3])Q4`, in which Q2 and Q3 are in series. Elements so joined act as one capacitive element whose phase angle changes a little with frequency. Such a circuit follows a systematic misfit better than the one with a single Q in their place, without telling what the added element stands for, and it comes up when no circuit of the catalogue describes the data. Papers rarely use them: 27 of the 293 circuits of 2 to 7 elements found in papers have such elements, against 42 % of the catalogue (a third of the circuits of up to 5 elements, 3657 of 10 905). The circuits that `catalog/priors.txt` lists with a weight above 0 are fitted all the same, such as `(RQC)` and `R(RQQ)`: the tick leaves out only circuits found in no paper. The counts under *How the ranking works* tell how many were left out. Without the tick they are fitted as well; the Bayesian ranking then lowers them only by the factor of the rule `C_beside_C` of the prior file (0.47 for each such element), and the BIC ranking not at all.

The search filters and counts eligible models before fitting, then shows a progress bar with completed/remaining models and completed fits. Each eligible circuit gets 32 random starts by default (selectable from 8 to 64). A start is the best of 16 random draws, scaled to the measured frequency and impedance window: the one whose curve is nearest to the data in ln|Z| and phase. Every start gets a short fit of up to 30 iterations. Short fits that came to the same χ² (within 0.1%) count as one result, and the six best different results are fitted to the end; when none of the six converges, the next six are tried, and so on. All fits use the current solver, weighting, sigma and tolerance; the iteration limit of the settings applies to the full fits. A circuit without a converged full fit is counted as rejected. More starts take longer and miss the best fit of a circuit less often. Every parameter is free, including Q's exponent and HN's shape parameters. The exponent of Q stays at 0.4 or above, and a circuit whose fit ends at 0.4 is rejected: such a Q stands for a resistor, and circuits made of several of them would fit any smooth curve. Models with at least as many parameters as real plus imaginary observations are skipped.

The search uses `Math.max(1, Math.min(12, (navigator.hardwareConcurrency || 4) - 1))` workers. They take their fits from one queue: as soon as a worker is done it gets the next fits, of the same circuit or of the next one, so no worker waits for the slowest fit of the others. The browser reports logical cores, not necessarily physical cores. If workers are unavailable, the existing main-thread fallback runs; Stop then waits for the current individual fit to finish.

Circuits with the same elements whose fitted curves differ on the dataset by less than 10% of the residuals (such as Voigt and ladder forms) are grouped into one equivalence class, retaining up to 100 classes in the live table. Two ranking modes are available:

- **Bayesian (default)**: ranks classes by posterior probability `P(M | D) ∝ P(D | M) · P(M)`, combining Laplace-approximated model evidence (`ln P(D | M)`) with literature prior weights from `catalog/priors.txt`: about the number of papers that use a circuit, and for circuits found in no paper a small weight that depends on their size and structure. Columns show posterior probability `P %`, `Δ ln P` relative to the best class, `Δ ln Z` (the evidence alone, relative to the same class) and `Prior` weight. All circuits are compared with the noise that the best fit of the search leaves (or with the measured sigma), so a popular circuit that misses the data cannot win by taking its own misfit as noise. A parameter that the data do not determine gains nothing, but the approximation, made at the fitted optimum, still charges for it when the fit left it far from the centre of its prior (up to about 3 ln units against the exact integral), so a circuit with an element that does nothing is ranked a little too low. When the residuals of the best fit vary smoothly with frequency, they are not independent noise: the log-likelihood of all circuits is then multiplied by `(1 - ρ)/(1 + ρ)`, with `ρ` the correlation of neighbouring residuals of the best fit (shown as *independent points* in the counts; at least 15 values count), so that a slightly better fit does not outweigh the prior. The **Literature prior** list above the table ranks the same fits again with the full weights (default), with a weak prior (square root of the weights above 1) or without prior (evidence only); nothing is fitted again.
- **BIC with element penalty**: ranks by `FOM` (**higher FOM is better**), with an **Element penalty λ slider** from 0 to 10 (step 0.25, default 1). Let `m=2*unmasked_points`, `k=number_of_fitted_parameters`, `e=number_of_elements`, and `SSEw=sum(weighted_residual²)` over real plus imaginary components. With sigma weights, FOM is `-SSEw - (k + λ*e)*ln(m)`; otherwise `-m*ln(max(SSEw/weighted_data_energy,1e-24)) - (k + λ*e)*ln(m)`. In this mode `Δ ln P` is half the difference in FOM from the best class, `P %` follows from it, and `Δ ln Z` and `Prior` show —.

By default, converged fits are kept and parameters at a limit, without a standard error, or with SE above the chosen threshold (default 50%) are listed in the **Notes** column; optional checkboxes in the setup dialog can discard such fits instead.

Click any column title to sort ascending/descending. Sorting only changes display order; retention always uses the ranking score (`ln P` or `FOM`). Residual mini-plots show Zr as a solid and Zi as a dashed line, with labeled percentage ticks, a zero line and logarithmic frequency ticks in Hz (written with SI prefixes: 100, 1.2k); each plot scales to its own residual range. The Residuals column sorts by RMS %, the rms of |Z − Z model|/|Z|, the same number as the misfit in the Parameters panel.

**Stop** retains completed full fits, including those of partially finished circuits; circuits that only had short fits are not listed. When the search ends or is stopped, the top-ranked row is selected and gets the focus, *Stop* goes away and *Cancel* becomes *Close*. The explanation of the ranking and the counts of the search are under *How the ranking works* above the table. Click a row (optionally choosing an equivalent form from its dropdown) and **Apply circuit** to stop and install its circuit, best fitted values, all fit flags and statistics. A limit already set for a parameter of the same name stays when the fitted value lies inside it; otherwise the limits of the search are taken. The clicked circuit stays chosen when the table is ranked again, even if an equivalent form then comes first in its row; the dropdown shows the one that will be applied. Applying is undoable. **Cancel** (**Close** once the search has ended) or Escape leaves the current model and parameters unchanged. The results are not kept, so once circuits are listed the dialog asks first: *Discard the results* stops the search and closes it; *Back to the results*, or Escape again, goes on. The selected dataset stays protected while the results dialog is open. Worker circuit caches are bounded.
