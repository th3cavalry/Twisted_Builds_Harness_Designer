# The JSON export

Build > JSON file, or File > Export as JSON. One UTF-8 file with a whole harness, for your own scripts and tools. Import reads it back as a new harness.

```json
{
  "format": "loomwerks-harness",
  "version": 1,
  "about": "https://github.com/th3cavalry/loomwerks/blob/loomwerks/docs/json.md",
  "name": "Engine harness",
  "wireList": [
    { "circuit": "C001", "function": "Fan +", "from": "ECU : 1", "to": "Fan : 1",
      "color": "RED", "stripe": "WHT", "size": "18 AWG", "lengthMm": 304.8 }
  ],
  "data": { "manifest": {}, "harness": {}, "connectors": [], "wires": [] }
}
```

- `wireList` is one row for each wire, to read. It is made from `data` when the file is written, and **ignored** when it is read back.
  `lengthMm` is the length to cut, or `null` if it is not known yet. Empty text means not entered.
- `data` holds the parts of a `.tbh` file under their names without `.json`: see [file-format.md](file-format.md). All lengths are in millimeters.
  To change a harness with a script, change `data`, keep the ids that things refer to each other by, and import the file.
- `version` goes up only when a script written for the old one would break. New fields can appear at any time.
