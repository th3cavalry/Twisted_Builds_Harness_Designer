// SPDX-License-Identifier: GPL-3.0-or-later
// Aftermarket modules, for the home page and Library > Modules. Every pin comes from the maker's own
// published pinout, linked in `source`. To add one, copy an entry: `pins` lists the names in pin order,
// split by |, with - for an empty pin and =COLOR for the maker's loom color. `superseal: true` on a plug whose maker says it
// is a Superseal 1.0, or draws it as one, shows where its pins are. `like` does that with the picture of another part number.
// `names` can also be a list, for terminals that are marked and not numbered. `firmware` lists what later firmware adds to
// the pins above, oldest first: { name, source, pins: { A26: 'DPO 1' } }, by the name of the pin.
import { builtInFace, SUPERSEAL } from './faces.js';

export const KINDS = { ecu: 'Engine ECUs', tcu: 'Transmission controllers', power: 'Power distribution', can: 'CAN gateways', dash: 'Dashes and displays' };

const COLORS = { B: 'black', BR: 'brown', G: 'green', GY: 'gray', L: 'blue', O: 'orange', P: 'pink', R: 'red', T: 'tan', V: 'violet', LG: 'light green', LL: 'light blue', LY: 'light yellow', W: 'white', Y: 'yellow' };
const color = (code) => code.replace(/[A-Z]+/g, (c) => COLORS[c] || c);
// How a plug's pins are named: by number, letter and number, or our own names for a fuse block.
const NAMES = { fuse: (i) => `${i < 10 ? 'A' : 'B'}${(i % 10) + 1}`, bus: (i) => 'AB'[i] };

const LIST = [
  {
    id: 'ecumaster-emu-pro-16', kind: 'ecu', maker: 'Ecumaster', name: 'EMU PRO 16',
    source: ['Pinout v1.1, 2023-02-24', 'https://www.ecumaster.com/files/EMU_PRO/EMU_PRO_16_Pinout_v1.1.pdf'],
    plugs: [
      { label: 'A', partNumber: '4-1437290-1', description: 'AMP Superseal 1.0, 34-pin', names: 'A',
        pins: 'Ignition 8|Injector 1|Injector 2|Injector 3|Injector 4|Injector 5|Injector 6|Injector 7|'
          + 'Injector 8|Ignition 7|Power GND|+5V source A|Digital 2|Digital 4|Digital 8|Digital 6 (turbo)|'
          + 'Power GND|Ignition 6|Power GND|Digital GND|Digital 1 (crank)|Digital 3|Digital 7|'
          + 'Digital 5 (turbo)|Auxiliary 9|Ignition 5|Ignition 4|Ignition 3|Ignition 2|Ignition 1|'
          + 'CAN 1 high (PC)|CAN 1 low (PC)|CAN 2 high|CAN 2 low' },
      { label: 'B', partNumber: '1473416-1', description: 'AMP Superseal 1.0, 26-pin', names: 'B',
        pins: 'Auxiliary 1 (WBO heater)|Auxiliary 2 (WBO heater)|Auxiliary 3 (WBO heater)|'
          + 'Auxiliary 4 (WBO heater)|Auxiliary 5|Auxiliary 6|Auxiliary 7|+12V supply|'
          + 'Digital GND (flash drive)|USB D- (flash drive)|USB D+ (flash drive)|+5V source A (flash drive)|'
          + 'Auxiliary 8|+12V supply|+12V switched|Knock sensor 1|Knock sensor 2|WBO 2 VGND (LSU 4.9)|'
          + 'Power GND|WBO 1 IP (LSU 4.9)|WBO 1 VS (LSU 4.9)|WBO 1 RCAL (LSU 4.9)|WBO 1 VGND (LSU 4.9)|'
          + 'WBO 2 IP (LSU 4.9)|WBO 2 VS (LSU 4.9)|WBO 2 RCAL (LSU 4.9)' },
      { label: 'C', partNumber: '4-1437290-0', description: 'AMP Superseal 1.0, 34-pin', names: 'C',
        pins: 'Auxiliary 10|Auxiliary 11|Auxiliary 12|Analog 7|Analog 10 (2k2 pull)|H-bridge 1A|H-bridge 2B|'
          + 'H-bridge 3A|H-bridge 2A|Analog 1 (MAP)|Analog 3|Analog 5|Analog 8|Analog 11 (2k2 pull)|'
          + 'Analog 13 (1k pull)|Analog 15 (330R pull)|H-bridge 3B|Analog 2|Analog 4|Analog 6|'
          + 'Analog 9 (2k2 pull)|Analog 12 (2k2 pull)|Analog 14 (1k pull)|Analog 16 (100R pull)|H-bridge 1B|'
          + 'LIN|+5V source B|+5V source B|Analog GND|Power GND|Precision analog 1|Precision analog 2|'
          + 'Precision analog 3|Precision analog 4' },
      { label: 'D', partNumber: '3-1437290-7', description: 'AMP Superseal 1.0, 26-pin', names: 'D',
        pins: 'Injector 10|Injector 11|Injector 12|Injector 13|Injector 14|Injector 15|Injector 16|Injector 9|'
          + 'Analog 17|Analog 18|Digital 9 / Analog 19|Digital 10 / Analog 20|Auxiliary 13|'
          + 'H-bridge 4A / Ignition 11|Precision analog 6|Precision analog 8|Analog GND|Power GND|'
          + 'Auxiliary 14|H-bridge 4B / Ignition 12|Precision analog 5|Precision analog 7|Ignition 9|'
          + 'Ignition 10|Auxiliary 16|Auxiliary 15' },
    ],
  },
  {
    id: 'ecumaster-emu-black', kind: 'ecu', maker: 'Ecumaster', name: 'EMU Black',
    source: ['EMU Black pinout, 2020', 'https://www.ecumaster.com/wp/wp-content/uploads/2020/05/EMU_Black_pinout.pdf'],
    plugs: [
      { label: 'Black', partNumber: '', description: '39-pin black plug', names: '',
        pins: 'Ignition coil 5|EGT in 1|Knock sensor in 1|Analog in 2|CLT in|WBO Vs|Camsync in 2|'
          + 'Primary trigger|Flex fuel in|Switch 1 in|RS232 TXD|CAN high|Battery +12V|Ignition coil 4|'
          + 'EGT in 2|Knock sensor in 2|Analog in 3|TPS in|WBO Ip|VSS in|Camsync in 1|WBO Rcal|Switch 2 in|'
          + 'RS232 RXD|CAN low|+5V supply|Power ground|ECU ground|Sensor ground|Analog in 4|Analog in 1|'
          + 'IAT in|WBO VGND|+5V supply|Analog in 5|Switch 3 in|Analog in 6|Sensor ground|Sensor ground' },
      { label: 'Grey', partNumber: '', description: '24-pin grey plug', names: '',
        pins: 'Ignition coil 6|H-bridge 1 winding A|H-bridge 2 winding A|AUX 6|AUX 3|Injector 4|Injector 1|'
          + 'Ignition coil 1|Ignition coil 3|H-bridge 1 winding B|H-bridge 2 winding B|AUX 5|'
          + 'AUX 2 / Injector 8|Injector 5|Injector 2|Ignition coil 2|Power ground|Ignition +12V|WBO heater|'
          + 'AUX 4 / Tacho|AUX 1 / Injector 7|Injector 6|Injector 3|Power ground' },
    ],
  },
  {
    id: 'haltech-elite-1500', kind: 'ecu', maker: 'Haltech', name: 'Elite 1500',
    note: 'Wire colors are those of Haltech\'s own loom.',
    source: ['Haltech support pages', 'https://support.haltech.com/portal/en/kb/articles/main-connector-34-pin-elite1500'],
    plugs: [
      { label: '34-pin', partNumber: '', description: 'Main plug, 34-pin', names: '', superseal: true,
        pins: 'DPO 2=V/BR|AVI 4=O/Y|IGN 1=Y/B|IGN 2=Y/R|IGN 3=Y/O|IGN 4=Y/G|-|-|+5V DC (100 mA)=O|'
          + 'Battery ground=B|Battery ground=B|+8V DC (100 mA)=O/W|12V ignition input=P|AVI 10 (TPS)=W|'
          + 'AVI 9 (MAP)=Y|AVI 2=O/B|AVI 3=O/R|DPO 1=V/B|INJ 1=L|INJ 2=L/B|INJ 3=L/BR|INJ 4=L/R|DPO 3=V/R|'
          + 'DPO 5 (fuel pump trigger)=B/Y|DPO 6 (ECR out)=B/R|ECU injector power input, required=R/L|-|-|-|'
          + '-|Stepper 1 P1 / DPO=G|Stepper 1 P2 / DPO=G/B|Stepper 1 P3 / DPO=G/BR|Stepper 1 P4 / DPO=G/R' },
      { label: '26-pin', partNumber: '', description: 'Main plug, 26-pin', names: '', superseal: true,
        pins: 'Crank trigger +=Y, shielded|Cam home +=Y, shielded|AVI 7 (air temp)=GY|AVI 8 (coolant temp)=V|'
          + 'Crank trigger -=G, shielded|Cam home -=G, shielded|SPI 4=GY/R, shielded|SPI 1=GY, shielded|'
          + 'SPI 2=GY/B, shielded|SPI 3=GY/BR, shielded|+13.8V ECU supply=R/W|'
          + 'AVI 6 (O2 input 1)=GY/O, shielded|AVI 1 (O2 input 2)=GY/Y, shielded|Signal ground=B/W|'
          + 'Signal ground=B/W|Signal ground=B/W|-|-|DPO 4=V/O|AVI 5=O/G|Knock 1=GY/G|-|CAN high=W|'
          + 'CAN low=L|DBW 1 / DPO=BR/B|DBW 2 / DPO=BR/R' },
    ],
  },
  {
    id: 'hptuners-core-ecu', kind: 'ecu', maker: 'HP Tuners', name: 'CORE ECU',
    source: ['CORE ECU install guide', 'https://docs.hptuners.com/CORE_ECU_Install_Guide/03_Pinouts/Pinouts/'],
    plugs: [
      { label: 'A', partNumber: '', description: '34-pin', names: 'A',
        pins: 'Throttle body 1 +12V source (10 A, fuse 1)|Low side 1 (2 A)|Injector 1|Injector 2|Injector 3|'
          + 'Injector 4|Injector 5|Low side 2 (2 A)|Throttle body 2 +12V source (10 A, fuse 2)|'
          + 'Throttle body 1P|Idle air coil 1N|Ignition 2|Ignition 4|Ignition 6|Ignition 8|Idle air coil 2N|'
          + 'Throttle body 2N|Throttle body 1N|Ignition 1|Ignition 3|Ignition 5|Ignition 7|Speed input 1|'
          + 'Speed input 2|Throttle body 2P|ECU ground / battery negative|Idle air coil 1P|Low side 6 (2 A)|'
          + 'Low side 7 (2 A)|Injector 8|Injector 7|Injector 6|Idle air coil 2P|'
          + 'ECU ground / battery negative' },
      { label: 'B', partNumber: '', description: '26-pin', names: 'B',
        pins: 'Injector 10|Injector 11|Injector 12|Injector 13|Injector 14|Injector 15|Injector 16|'
          + 'Crankshaft position|Speed input 3|Camshaft position 1|Camshaft position 2|Camshaft position 3|'
          + 'Camshaft position 4|Injector 9|Frequency/digital input 1|Frequency/digital input 2|'
          + 'Frequency/digital input 3|Frequency/digital input 4|Low side 12 (2 A)|'
          + 'ECU ground / battery negative|Speed input 4|Low side 4 (2 A)|Low side 3 (2 A)|Low side 5 (2 A)|'
          + 'Low side 11 (2 A)|ECU ground / battery negative' },
      { label: 'C', partNumber: '', description: '34-pin', names: 'C',
        pins: 'Switched ignition +12V source (10 A, fuse 3)|Low side 10 (2 A)|Low side 9 (2 A)|'
          + 'High side 1 (5 A)|High side 2 (5 A)|High side 3 (5 A)|High side 4 (5 A)|Low side 14 (2 A)|'
          + 'Low side 13 (2 A)|ECU ground / battery negative|Analog input 2|Analog input 4|'
          + 'Lambda IP1 (pump current)|Lambda VM1 (virtual ground)|Lambda IP2 (pump current)|'
          + 'Lambda VM2 (virtual ground)|ECU ground / battery negative|Lambda heater 1 (low side)|'
          + 'Analog input 5|Analog input 6|Lambda UN2 (Nernst voltage)|Lambda IA2 (trim resistor)|'
          + 'Lambda UN1 (Nernst voltage)|Lambda IA1 (trim resistor)|Analog input 3|'
          + 'Lambda heater 2 (low side)|Low side 8 (2 A)|Analog input 7|Analog input 8|Analog input 9|'
          + 'Analog input 10|Analog input 11|Analog input 12|NTC temp input 5' },
      { label: 'D', partNumber: '', description: '26-pin', names: 'D',
        pins: 'Knock input 1|Sensor / analog ground|Sensor +5V 1|Sensor / digital ground|Sensor +5V 2|'
          + 'HPTnet CAN N|Battery +12V source (10 A, fuse 4)|Knock input 2|NTC temp input 1|'
          + 'NTC temp input 2|NTC temp input 3|HPTnet CAN P|HPTnet +12V|NTC temp input 4|Ethernet Tx N|'
          + 'Ethernet Rx N|CAN A N|CAN B N|HPTnet ground|Analog input 1|LIN bus (future use)|Ethernet Tx P|'
          + 'Ethernet Rx P|CAN A P|CAN B P|ECU ground / battery negative' },
    ],
  },
  {
    id: 'maxxecu-gen2-race', kind: 'ecu', maker: 'MaxxECU', name: 'GEN2 RACE',
    note: 'MX3 and MX4 use a keying that only MaxxECU sells (kits 2418 and 2419).',
    source: ['GEN2 pinout page', 'https://maxxecu.com/webhelp/wirings-maxxecu_gen2_pinout.html'],
    plugs: [
      { label: 'MX1', partNumber: '4-1437290-0', description: 'Superseal 1.0, 34-pin, kit 2416', names: '',
        pins: 'Ignition 1|Ignition 2|Ignition 3|Ignition 4|GP out 1 (ground)|GP out 2 (ground)|'
          + 'GP out 3 (ground)|GP out 4 (ground)|Engine ground, to the cylinder head|Digital/VR 1 signal +|'
          + 'Digital/VR 1 signal -|Digital/VR 1 supply|Digital/VR 1 shield|'
          + 'Sensor ground, not to engine ground|CAN low|CAN high|GP out 5 (ground)|Digital/VR 2 signal +|'
          + 'Digital/VR 2 signal -|Digital/VR 2 supply|Digital/VR 2 shield|+5V supply|Digital/VR 3 signal +|'
          + 'Digital/VR 4 signal +|+12V supply 1, main|AIN 1|AIN 2|AIN 3|AIN 4|AIN 5|Injector 1|Injector 2|'
          + 'Injector 3|Injector 4' },
      { label: 'MX2', partNumber: '4-1437290-1', description: 'Superseal 1.0, 34-pin, kit 2417', names: '',
        pins: 'Ignition 5|Ignition 6|GP out 6 (ground)|AIN 6|AIN 7|AIN 8|GP out 13 (H-bridge 1)|'
          + 'GP out 14 (H-bridge 1)|Engine ground, to the cylinder head|WBO2 1 VS|WBO2 1 COM/VREF|'
          + 'GP out 7 / WBO2 1 heater -|AIN 9|AIN 10|AIN 11|AIN 12|AIN 13|WBO2 1 RCAL|WBO2 1 IP|'
          + 'WBO2 1 heater +12V|WBO2 1 shield|AIN 14|AIN 15|+12V supply 3, ignition key|'
          + '+12V supply 2, for 12V outputs over 10 A|Knock 1 shield|Knock 1 -|Knock 1 +|Knock 2 shield|'
          + 'Knock 2 -|Knock 2 +|AIN 16|Injector 5|Injector 6' },
      { label: 'MX3', partNumber: '', description: '34-pin, kit 2418', names: '',
        pins: 'GP out 15 (H-bridge 2)|GP out 16 (H-bridge 2)|Ignition 7|Ignition 8|Ignition 9|Ignition 10|'
          + 'Ignition 11|Ignition 12|Engine ground, to the cylinder head|WBO2 2 VS|WBO2 2 COM/VREF|'
          + 'GP out 8 / WBO2 2 heater -|WBO2 2 shield|GP out 9 (12V)|GP out 10 (12V)|GP out 11 (12V)|'
          + 'GP out 12 (12V)|WBO2 2 RCAL|WBO2 2 IP|WBO2 2 heater +12V|AIN 17|AIN 18|AIN 19|AIN 20|AIN 21|'
          + 'AIN 22|AIN 23|AIN 24|Injector 7|Injector 8|Injector 9|Injector 10|Injector 11|Injector 12' },
      { label: 'MX4', partNumber: '', description: '34-pin, kit 2419', names: '',
        pins: 'Digital/VR 5 shield|Digital/VR 5 signal -|Digital/VR 5 signal +|Digital/VR 6 shield|'
          + 'Digital/VR 6 signal -|Digital/VR 6 signal +|Digital/VR 7 shield|Digital/VR 7 signal -|'
          + 'Digital/VR 7 signal +|EGT 1 +, yellow|EGT 2 +, yellow|EGT 3 +, yellow|EGT 4 +, yellow|'
          + 'EGT 5 +, yellow|EGT 6 +, yellow|EGT 7 +, yellow|EGT 8 +, yellow|EGT 1 -, red|EGT 2 -, red|'
          + 'EGT 3 -, red|EGT 4 -, red|EGT 5 -, red|EGT 6 -, red|EGT 7 -, red|EGT 8 -, red|'
          + 'Digital/VR 8 shield|Digital/VR 8 signal -|Digital/VR 8 signal +|CAN 2 low|CAN 2 high|'
          + 'Injector 13|Injector 14|Injector 15|Injector 16' },
    ],
  },
  {
    id: 'holley-terminator-x', kind: 'ecu', maker: 'Holley', name: 'Terminator X and X Max',
    note: 'Main harness plugs only. The X Max also has plugs for the throttle and transmission, which this manual does not list.',
    source: ['Terminator X manual', 'https://images.carid.com/holley/items/pdf/550-916-manual.pdf'],
    plugs: [
      { label: 'J1A', partNumber: '', description: '34-pin', names: 'A',
        pins: 'Coil - input|Fuel pump relay out (+12V, 10 A max)|Input 2|Input 4|TPS input|Points output|'
          + 'WB1 COMPR2|WB1 shield|WB heater -|Switched +12V input|Manifold air temp input|Input 1|Input 3|'
          + 'Cam/crank ground|Gauge output|WB1 COMPR1|WB1 VS-/IP+|Sensor ground|Coolant temp input|'
          + 'Oil pressure input|Knock sensor 2 input|Cam input / bypass out|MAP sensor input|CAN low|'
          + 'WB1 VS+|Sensor +5V|Bypass out|EST/Spout output|Knock sensor 1 input|Crank speed input|'
          + 'Fuel pressure input|CAN high|WB1 IP+|WB heater +' },
      { label: 'J1B', partNumber: '', description: '26-pin', names: 'B',
        pins: 'IAC A low|IAC A high|PWM 4 output|Injector F (cyl 6)|Injector G (cyl 7)|Injector H (cyl 8)|'
          + 'Injector E (cyl 5)|IAC B low|IAC B high|PWM 3 output|PWM 2 output|PWM 1 output|'
          + 'Injector D (cyl 4)|Ground|EST B (cyl 2)|EST D (cyl 4)|EST F (cyl 6)|EST H (cyl 8)|'
          + 'Injector A (cyl 1)|EST 12V output|EST A (cyl 1)|EST C (cyl 3)|EST E (cyl 5)|EST G (cyl 7)|'
          + 'Injector C (cyl 3)|Injector B (cyl 2)' },
    ],
  },
  {
    id: 'turbolamik-tcu', kind: 'tcu', maker: 'TurboLamik', name: 'TCU for ZF 6HP and 8HP', short: 'TurboLamik',
    note: 'The solenoid outputs depend on the gearbox: see the maker\'s page. It does not say what pins 49, 80 and 85 do, or which TCU version the table is for.',
    source: ['TurboLamik manual', 'https://manual.turbolamik.eu/docs/wiring/pinout/'],
    plugs: [
      { label: 'TCU', partNumber: '', description: '90-pin', names: '',
        pins: 'TCU ground|TCU ground|TCU ground|A2 clutch in, 0-5 V|A3 analog in|A4 TPS in|A5 MAP sensor in|'
          + 'LCD SDA|LCD SCL|A6 paddles 2 MUX|A7 foot brake in, +12V|A8 analog in|A9 hand brake in, ground|'
          + 'Oil temp in (gearbox plug 1)|A10 program switch, 0-5 V|'
          + 'Sensor ground, oil temp (gearbox plug 13)|Sensor ground|Sensor ground|Sensor ground|'
          + 'Sensor ground|+9V out 0.15 A, speed sensors (gearbox plug 3)|+12V out 0.5 A|+12V out 0.5 A|'
          + 'Sensor ground|Sensor ground|Sensor ground|Sensor ground|+5V out|+5V out|+5V out|A1 analog in|'
          + 'AUX 1, 0.5 A, fan relay|AUX 2, 0.5 A, torque reduction to ECU|AUX, 0.5 A, low side|'
          + 'Ignition +12V|A11 shift up, ground|A12 shift down, ground|AUX, 0.5 A, low side|'
          + 'AUX, 0.5 A, low side|AUX, 0.5 A, low side|AUX, 0.5 A, low side|AUX, 0.5 A, low side|'
          + 'Power ground, AUX and solenoids|Power ground, AUX and solenoids|'
          + 'Power ground, AUX and solenoids|Analog out, gear, 0-5 V|Analog out, low side, 10 mA|'
          + 'Analog out, low side, 10 mA|-|Analog out 2, torque reduction to ECU|Battery +12V, 15 A fuse|'
          + 'Battery +12V, 15 A fuse|Battery +12V, 15 A fuse|AUX 9, 5 A, VSS out|AUX 10, 5 A, low side|'
          + 'AUX 11, 3 A, neutral, high side|AUX 12, 3 A, reverse light, high side|CAN 1 high|CAN 1 high|'
          + 'CAN 1 high|+5V out, LCD|+5V out|+5V out|Universal speed in|Engine speed in|'
          + 'CAN 2 low, engine ECU|CAN 2 high, engine ECU|CAN 1 low, gear selector|'
          + 'CAN 1 high, gear selector|+12V out 0.5 A|Gearbox speed sensor 2 (gearbox plug 10)|'
          + 'Gearbox speed sensor 1 (gearbox plug 8)|Gearbox ground (gearbox plug 1)|'
          + 'Gearbox ground (gearbox plug 1)|Gearbox ground (gearbox plug 1)|Solenoid out (gearbox plug)|'
          + 'Solenoid out (gearbox plug)|Solenoid out (gearbox plug)|Solenoid out (gearbox plug)|-|'
          + 'Solenoid out (gearbox plug)|Solenoid out (gearbox plug)|Solenoid out (gearbox plug)|'
          + 'Solenoid out (gearbox plug)|-|Solenoid out (gearbox plug)|Solenoid out (gearbox plug)|'
          + 'CAN 1 low|CAN 1 low|CAN 1 low' },
    ],
  },
  {
    id: 'ecumaster-pmu-16', kind: 'power', maker: 'Ecumaster', name: 'PMU-16',
    note: 'Outputs are 25 A high side. Battery power goes to the stud, not to this plug.',
    source: ['Pinout v1.0, 2023-09-27', 'https://ecumaster.com/files/PMU/PMU-16_Pinout_v1.0.pdf'],
    plugs: [
      { label: 'PMU', partNumber: '', description: 'Sicma / FCI, 39-pin', names: '',
        pins: 'Output O13|Output O12|Output O11|Output O10|Output O9|Input A9|+12V switched|Input A14|'
          + 'Output O8 (wipers)|Output O7|Output O6|Output O5|Output O4|Output O14|+5V output|Input A2|'
          + 'Input A4|Input A6|Input A8|Input A11|Input A13|Input A16|CAN 1 high (PC)|CAN 2 high|Ground|'
          + 'Output O3|Output O15|Output O16|Input A1|Input A3|Input A5|Input A7|Input A10|Input A12|'
          + 'Input A15|CAN 1 low (PC)|CAN 2 low|Output O1|Output O2' },
      { label: 'stud', partNumber: '', description: 'M6 stud', names: '',
        pins: 'Battery +12V' },
    ],
  },
  {
    id: 'bussmann-15303-1', kind: 'power', maker: 'Eaton Bussmann', name: '15303-1 fuse block, 20 mini fuses', short: 'Fuse block',
    note: 'Two buses of ten fuses. The maker does not number the cavities, so A1 to B10 are our names.',
    source: ['15300 series data sheet', 'https://dtsheet.com/doc/1426331/15300-series-rtmr'],
    plugs: [
      { label: 'outputs', partNumber: '15303-1', description: '20 outputs', names: 'fuse',
        pins: 'Fuse output|Fuse output|Fuse output|Fuse output|Fuse output|Fuse output|Fuse output|'
          + 'Fuse output|Fuse output|Fuse output|Fuse output|Fuse output|Fuse output|Fuse output|'
          + 'Fuse output|Fuse output|Fuse output|Fuse output|Fuse output|Fuse output' },
      { label: 'studs', partNumber: '', description: 'Input studs', names: 'bus',
        pins: 'Bus A feed|Bus B feed' },
    ],
  },
  {
    id: 'autosportlabs-esp32-can-x2', kind: 'can', maker: 'Autosport Labs', name: 'ESP32-CAN-X2 Rev D',
    note: 'The current board, Rev D, with two 4-pin plugs at the top. Rev C has one 6-pin plug: see its own entry. Signals on the two long headers are 3.3 V: 12 V on one damages the board. Pins marked PSRAM and startup are from the datasheet of its ESP32-S3-WROOM-1-N8R8. The maker warns that pigtail colors may not match.',
    source: ['Autosport Labs wiki', 'https://wiki.autosportlabs.com/ESP32-CAN-X2'],
    plugs: [
      { label: 'X1', partNumber: '', description: '4-pin', names: '',
        pins: '+12V in|CAN 1 high|CAN 1 low|Ground' },
      { label: 'X2', partNumber: '', description: '4-pin', names: '',
        pins: '+12V in|CAN 2 high|CAN 2 low|Ground' },
      { label: 'SV1', partNumber: '', description: 'Left pin header, 20-pin, 3.3 V signals', names: '',
        pins: 'CAN 1 high|CAN 1 low|CAN 2 high|CAN 2 low|Serial RX|Serial TX|IO14|IO21|IO47|IO48|'
          + 'IO45 (read at startup)|IO35 (used by PSRAM)|IO36 (used by PSRAM)|IO37 (used by PSRAM)|IO38|'
          + 'IO39|IO40|IO41|IO42|IO1' },
      { label: 'SV2', partNumber: '', description: 'Right pin header, 20-pin, 3.3 V signals, pin 1 at the bottom', names: '',
        pins: 'IO4|IO5|IO15|IO16|IO17|IO18|IO8|IO46 (read at startup)|IO9|IO0 (Boot button)|IO2 (blue LED)|'
          + '3.3V out (100 mA)|3.3V out (100 mA)|+5V out (1.5 A)|+5V out (1.5 A)|Ground|Ground|Ground|'
          + '+12V in|+12V in' },
    ],
  },
  {
    id: 'autosportlabs-esp32-can-x2-revc', kind: 'can', maker: 'Autosport Labs', name: 'ESP32-CAN-X2 Rev C',
    note: 'With one 6-pin plug at the top, in another pin order than Rev D. The long headers are from the pin map on the main page of the maker. Signals on the two long headers are 3.3 V: 12 V on one damages the board. Pins marked PSRAM and startup are from the datasheet of its ESP32-S3-WROOM-1-N8R8. The maker warns that pigtail colors may not match.',
    source: ['Rev C wiki page', 'https://wiki.autosportlabs.com/ESP32-CAN-X2/RevC'],
    plugs: [
      { label: 'X5', partNumber: '', description: 'JST-PH, 6-pin', names: '',
        pins: 'CAN 1 low|CAN 2 low|CAN 2 high|Ground|CAN 1 high|+12V in' },
      { label: 'SV1', partNumber: '', description: 'Left pin header, 20-pin, 3.3 V signals', names: '',
        pins: 'CAN 1 high|CAN 1 low|CAN 2 high|CAN 2 low|Serial RX|Serial TX|IO14|IO21|IO47|IO48|'
          + 'IO45 (read at startup)|IO35 (used by PSRAM)|IO36 (used by PSRAM)|IO37 (used by PSRAM)|IO38|'
          + 'IO39|IO40|IO41|IO42|IO1' },
      { label: 'SV2', partNumber: '', description: 'Right pin header, 20-pin, 3.3 V signals, pin 1 at the bottom', names: '',
        pins: 'IO4|IO5|IO15|IO16|IO17|IO18|IO8|IO46 (read at startup)|IO9|IO0 (Boot button)|IO2 (blue LED)|'
          + '3.3V out (100 mA)|3.3V out (100 mA)|+5V out (1.5 A)|+5V out (1.5 A)|Ground|Ground|Ground|'
          + '+12V in|+12V in' },
    ],
  },
  {
    id: 'ecumaster-emu-pro-8', kind: 'ecu', maker: 'Ecumaster', name: 'EMU PRO 8',
    source: ['Pinout v1.0', 'https://www.ecumaster.com/files/EMU_PRO/EMU_PRO_8_Pinout_v1.0.pdf'],
    plugs: [
      { label: 'A', partNumber: '4-1437290-1', description: 'AMP Superseal 1.0, 34-pin', names: 'A',
        pins: 'Ignition 8|Injector 1|Injector 2|Injector 3|Injector 4|Injector 5|Injector 6|Injector 7|'
          + 'Injector 8|Ignition 7|Power GND|+5V source A|Digital 2|Digital 4|Digital 8|Digital 6 (turbo)|'
          + 'Power GND|Ignition 6|Power GND|Digital GND|Digital 1 (crank)|Digital 3|Digital 7|'
          + 'Digital 5 (turbo)|Auxiliary 9|Ignition 5|Ignition 4|Ignition 3|Ignition 2|Ignition 1|'
          + 'CAN 1 high (PC)|CAN 1 low (PC)|CAN 2 high|CAN 2 low' },
      { label: 'B', partNumber: '1473416-1', description: 'AMP Superseal 1.0, 26-pin', names: 'B',
        pins: 'Auxiliary 1 (WBO heater)|Auxiliary 2 (WBO heater)|Auxiliary 3 (WBO heater)|'
          + 'Auxiliary 4 (WBO heater)|Auxiliary 5|Auxiliary 6|Auxiliary 7|+12V supply|'
          + 'Digital GND (flash drive)|USB D- (flash drive)|USB D+ (flash drive)|+5V source A (flash drive)|'
          + 'Auxiliary 8|+12V supply|+12V switched|Knock sensor 1|Knock sensor 2|WBO 2 VGND (LSU 4.9)|'
          + 'Power GND|WBO 1 IP (LSU 4.9)|WBO 1 VS (LSU 4.9)|WBO 1 RCAL (LSU 4.9)|WBO 1 VGND (LSU 4.9)|'
          + 'WBO 2 IP (LSU 4.9)|WBO 2 VS (LSU 4.9)|WBO 2 RCAL (LSU 4.9)' },
      { label: 'C', partNumber: '4-1437290-0', description: 'AMP Superseal 1.0, 34-pin', names: 'C',
        pins: 'Auxiliary 10|Auxiliary 11|Auxiliary 12|Analog 7|Analog 10 (2k2 pull)|H-bridge 1A|H-bridge 2B|'
          + 'H-bridge 3A|H-bridge 2A|Analog 1 (MAP)|Analog 3|Analog 5|Analog 8|Analog 11 (2k2 pull)|'
          + 'Analog 13 (1k pull)|Analog 15 (330R pull)|H-bridge 3B|Analog 2|Analog 4|Analog 6|'
          + 'Analog 9 (2k2 pull)|Analog 12 (2k2 pull)|Analog 14 (1k pull)|Analog 16 (100R pull)|H-bridge 1B|'
          + 'LIN|+5V source B|+5V source B|Analog GND|Power GND|Precision analog 1|Precision analog 2|'
          + 'Precision analog 3|Precision analog 4' },
    ],
  },
  {
    id: 'haltech-elite-2500', kind: 'ecu', maker: 'Haltech', name: 'Elite 2500',
    note: 'Wire colors are those of Haltech\'s own loom.',
    source: ['Haltech support pages', 'https://support.haltech.com/portal/en/kb/articles/main-connector-34-pin-elite2500'],
    plugs: [
      { label: '34-pin', partNumber: '', description: 'Main plug, 34-pin', names: '', superseal: true,
        pins: 'DPO 2=V/BR|AVI 4=O/Y|IGN 1=Y/B|IGN 2=Y/R|IGN 3=Y/O|IGN 4=Y/G|IGN 5=Y/BR|IGN 6=Y/L|+5V DC=O|'
          + 'Battery ground=B|Battery ground=B|+8V DC=O/W|12V ignition input=P|AVI 10 (TPS)=W|AVI 9 (MAP)=Y|'
          + 'AVI 2=O/B|AVI 3=O/R|DPO 1=V/B|INJ 1=L|INJ 2=L/B|INJ 3=L/BR|INJ 4=L/R|DPO 3=V/R|'
          + 'DPO 5 (fuel pump trigger)=B/Y|DPO 6 (ECR out)=B/R|ECU injector power input (required)=R/L|INJ 5=L/O|INJ 6=L/Y|'
          + 'INJ 7=L/G|INJ 8=L/V|Stepper 1 P1 / DPO=G|Stepper 1 P2 / DPO=G/B|Stepper 1 P3 / DPO=G/BR|'
          + 'Stepper 1 P4 / DPO=G/R' },
      { label: '26-pin', partNumber: '', description: 'Main plug, 26-pin', names: '', superseal: true,
        pins: 'Crank trigger +=Y, shielded|Cam home +=Y, shielded|AVI 7 (air temp)=GY|AVI 8 (coolant temp)=V|'
          + 'Crank trigger -=G, shielded|Cam home -=G, shielded|SPI 4=GY/R, shielded|SPI 1=GY, shielded|'
          + 'SPI 2=GY/B, shielded|SPI 3=GY/BR, shielded|+13.8V ECU supply=R/W|AVI 6 (O2 input 1)=GY/O, shielded|'
          + 'AVI 1 (O2 input 2)=GY/Y, shielded|Signal ground=B/W|Signal ground=B/W|Signal ground=B/W|IGN 7=Y/V|'
          + 'IGN 8=Y/GY|DPO 4=V/O|AVI 5=O/G|Knock 1=GY/G|Knock 2=GY/L|CAN high=W|CAN low=L|DBW 1 / DPO=BR/B|'
          + 'DBW 2 / DPO=BR/R' },
    ],
  },
  {
    id: 'haltech-nexus-r5', kind: 'ecu', maker: 'Haltech', name: 'Nexus R5',
    note: 'Functions and wire colors as Haltech\'s own V8 harness uses them. Battery power and ground go to separate plugs on the case.',
    source: ['HT-186200 guide, pages 4 and 5', 'https://cdn.shopify.com/s/files/1/0091/3450/6041/files/HT-186200_QSG_v9_WEB.pdf'],
    plugs: [
      { label: 'A', partNumber: '', description: 'Superseal 34-pin, keyway 1', names: 'A', superseal: true,
        pins: 'Injector 1=L|Injector 2=L/B|Injector 3=L/BR|Injector 4=L/R|Injector 5=L/O|Injector 6=L/Y|'
          + 'Injector 7=L/G|Injector 8=L/V|DPO 1=V/B|Power ground=B|Power ground=B|DPO 2=V/BR|'
          + 'Ignition switch 1=P|DPO 3=V/R|DPO 4=V/O|DPO 5=V/Y|DPO 6=V/G|DPO 7=B/Y|HBO 1=BR/B|HBO 2=BR/R|'
          + 'HBO 3=BR/G|HBO 4=BR/P|CAN 1 high=W|CAN 1 low=L|DPO 8=V|Ignition switch 2=R|Ignition 1=Y/B|'
          + 'Ignition 2=Y/R|Ignition 3=Y/O|Ignition 4=Y/G|Ignition 5=Y/BR|Ignition 6=Y/L|Ignition 7=Y/V|'
          + 'Ignition 8=Y/GY' },
      { label: 'B', partNumber: '', description: 'Superseal 26-pin, keyway 1', names: 'B', superseal: true,
        pins: 'Injector secondary 1=LL|Injector secondary 2=LL/B|Injector secondary 3=LL/BR|'
          + 'Injector secondary 4=LL/R|Injector secondary 5=LL/O|Injector secondary 6=LL/Y|'
          + 'Injector secondary 7=LL/G|Injector secondary 8=LL/V|SPI 7=GY/G|SPI 8=GY/V|SPI 9=GY/L|SPI 10=GY/W|-|'
          + 'Injector 17=LL/GY|IGN 9=LY/B|IGN 10=LY/R|IGN 11=LY/O|IGN 12=LY/G|-|Injector 18=LL/L|'
          + 'Wideband 2, wire 1=GY|Wideband 2, wire 2=Y|Wideband 2, wire 3=R|Wideband 2, wire 4=B|'
          + 'Wideband 2, wire 5=W|Wideband 2, wire 6=G' },
      { label: 'C', partNumber: '', description: 'Superseal 34-pin, keyway 2', names: 'C', superseal: true,
        pins: 'Trigger +=Y|Trigger -=G|Home +=Y|Home -=G|SPI 1 (vehicle speed)=GY/BR|SPI 2=GY/R|SPI 3=GY/O|'
          + 'SPI 4 (flex fuel)=GY/Y|+8V sensor supply=O/W|Coolant temperature=W|Air temperature=W/Y|'
          + 'Fuel pressure=W/GY|Oil pressure=W/V|Oil temperature=W/G|TPS=W/O|AVI 7=W/B|AVI 8=W/BR|AVI 9=W/R|'
          + 'SPI 5 (driveshaft speed)=GY/P|SPI 6=GY/LG|CAN 2 high=W|CAN 2 low=L|-|-|+5V sensor supply=O|'
          + 'Signal ground A=B/W|AVI 10=LG|MAP=LG/B|Wideband 1, wire 1=GY|Wideband 1, wire 2=Y|'
          + 'Wideband 1, wire 3=R|Wideband 1, wire 4=B|Wideband 1, wire 5=W|Wideband 1, wire 6=G' },
      { label: 'D', partNumber: '', description: 'Superseal 26-pin, keyway 3', names: 'D', superseal: true,
        pins: '+12V CAN power=P/R|+12V sensor supply=P/BR|Starter output=P/B|HCO 4=P/O|HCO 5=P/Y|HCO 6=P/G|'
          + 'HCO 7=P/V|HCO 8=P/L|Signal ground B=B/GY|AVI 12=LG/BR|AVI 13=LG/R|AVI 14=LG/O|HCO 9=P/GY|HCO 10=P/W|'
          + '+5V sensor supply=O/R|AVI 15=LG/Y|AVI 16=LG/G|AVI 17=LG/V|HCO 11=P/LG|HCO 12=P/LL|AVI 18=G/B|'
          + 'AVI 19=G/BR|AVI 20=G/R|AVI 21=G/O|AVI 22=G/Y|AVI 23=G/V' },
      { label: 'E', partNumber: 'DTP06-4S', description: 'DTP 4-pin', names: 'E',
        pins: 'Injector power=R/L|Ignition coil power=R/Y|Fuel pump=R/O|Thermofan=R/G' },
    ],
  },
  {
    id: 'haltech-pd16', kind: 'power', maker: 'Haltech', name: 'PD16',
    note: 'Wire colors are those of Haltech\'s own loom. Battery power goes to a separate plug on the case.',
    source: ['Wiring diagram 1.4, February 2023', 'https://cdn.shopify.com/s/files/1/0091/3450/6041/files/PD16_WiringDiagram.pdf'],
    plugs: [
      { label: 'A', partNumber: '', description: 'Superseal 34-pin, keyway 1', names: 'A', superseal: true,
        pins: 'HBO 1=BR/Y|HBO 2=BR/L|8A HCO 1=P/R|8A HCO 2=P/BR|8A HCO 3=P/B|8A HCO 4=P/O|8A HCO 5=P/Y|'
          + '8A HCO 6=P/G|8A HCO 7=P/V|8A HCO 8=P/L|Signal ground=B/W|Sensor +5V=O|Ignition switch input=P|'
          + 'SPI 1=GY/BR|SPI 2=GY/R|SPI 3=GY/O|8A HCO 9=P/GY|8A HCO 10=P/W|SPI 4=GY/Y|AVI 1=W|AVI 2=W/Y|'
          + 'CAN ground=B|CAN high=W|CAN low=L|CAN +12V out / ignition switch input=P|Ignition switch power=R|'
          + 'AVI 3=W/GY|AVI 4=W/V|-|-|Battery ground=B|Battery ground=B|Battery ground=B|Battery ground=B' },
      { label: 'B', partNumber: 'DTP06-4S', description: 'DTP 4-pin', names: 'B',
        pins: '25A HCO 1=R/L|25A HCO 2=R/Y|25A HCO 3=R/O|25A HCO 4=R/G' },
    ],
  },
  {
    id: 'aem-infinity-506-508', kind: 'ecu', maker: 'AEM', name: 'Infinity 506 and 508',
    note: 'Coil pins only drive an igniter or CDI: never wire them straight to a coil. Pin 10 needs battery power before pin 48 sees the ignition switch. Analog inputs take 5 V at most. Four pins differ on the 508.',
    source: ['30-3705 mini harness manual, 2021', 'https://documents.aemelectronics.com/techlibrary_30-3705_infinity_mini-harness.pdf'],
    plugs: [
      { label: 'C1', partNumber: '', description: 'Molex MX123, 80-pin', names: 'C1-',
        pins: 'Low side 4 out|Low side 5 out|Low side 6 out (508: injector 7)|Low side 7 out (508: injector 8)|'
          + 'UEGO 1 heater|UEGO 1 IA|UEGO 1 IP|UEGO 1 UN|UEGO 1 VM|+12V permanent (CPU)|Coil 4|Coil 3|Coil 2|'
          + 'Coil 1|Coil 6|Coil 5|Crank VR +|Crank VR -|Cam 1 VR -|Cam 1 VR +|Low side 2 out|Low side 3 out|'
          + 'Sensor ground 1|Sensor ground 1|Crank Hall|Cam 1 Hall|Digital in 2|Digital in 3|'
          + 'Digital in 4 (RS232 RX)|Digital in 5 (RS232 TX)|Digital in 6 (508: coil 7)|'
          + 'Digital in 7 (508: coil 8)|Power ground|CAN A low|CAN A high|CAN B low (reserved)|CAN B high (reserved)|Temperature in 1|'
          + 'Temperature in 2|Temperature in 3|Low side 0 out|Low side 1 out|Power ground|Knock 1|Knock 2|'
          + 'Power ground|Main relay control (switched ground)|Ignition switch in|+5V out 1|+5V out 1|Analog in 7|Analog in 8|'
          + 'Analog in 9|VR 2 +|VR 2 -|VR 3 -|VR 3 +|High side 0 out|Stepper 1B|Stepper 2B|Throttle motor 1 -|'
          + 'Throttle motor 1 +|+12V in (main relay)|Injector 6|Injector 5|Injector 4|Power ground|+12V in (main relay)|Analog in 19|'
          + 'Analog in 18|Analog in 16|Flash enable|Analog in 13|Analog in 11|Analog in 10|Injector 3|Injector 2|'
          + 'Injector 1|Stepper 2A|Stepper 1A' },
    ],
  },
  {
    id: 'ampefi-ms3pro-evo-plus', kind: 'ecu', maker: 'AMP EFI', name: 'MS3Pro EVO+',
    note: 'Wire colors are those of the maker\'s own loom. It says to take both power grounds and logic ground to battery negative.',
    source: ['Manual for firmware 1.6.1, section 4.1', 'https://cdn.shopify.com/s/files/1/0960/0014/7754/files/MS3Pro_User_Manual_Firmware_1.6.1_EVO.pdf?v=1760643022'],
    plugs: [
      { label: 'White', partNumber: '', description: '35-pin white plug', names: '',
        pins: 'High current out 1=LG|High current out 2=LG/L|Injector J=W/Y|Injector I=W/GY|'
          + 'High current out 3=LG/R|CKP +=W, shielded|Knock 2=O/R|+5V reference=GY|TPS=LL, shielded|'
          + 'MAT (air temp)=O|CLT (coolant temp)=Y|Analog in 6=LL/G|Logic ground=B|PWM / idle out 1=LG|'
          + 'CKP -=B, shielded|Shield ground|Analog in 7=LL/L|Sensor return=B/W|Analog in 1=LL/L|'
          + 'Analog in 2=LL/R|Analog in 3=LL/V|Analog in 4=LL/P|Analog in 5=LL/R|Tach out=LG/V|O2 in=P|'
          + 'CMP +=Y, shielded|CMP -=R, shielded|Fuel pump relay out=V|PWM out 2=G/P|PWM out 3=G/BR|Knock 1=O/V|'
          + 'Digital switched in 1=GY/O|CAN low=T/R|CAN high=T|+12V switched power=R' },
      { label: 'Gray', partNumber: '', description: '35-pin gray plug (blue on the HD version)', names: '',
        pins: 'Injector A=W|Injector B=W/O|Ground=B|Injector C=W/G|Ground=B|Injector D=W/P|Ground=B|Injector E=W/R|'
          + 'Ground=B|Injector F=W/BR|Injector G=W/L|Injector H=W/V|Spark G=Y/L|Spark E=Y/R|Spark C=Y/G|'
          + 'Spark H=Y/V|Digital frequency in 2 (Hall)=V/R|Shield ground|Digital switched 12V in=GY/L|'
          + 'Digital switched in 2=GY/R|Digital frequency in 3 (unconditioned)|'
          + 'Digital frequency in 3 (VR+)=V, shielded|Digital frequency in 3 (VR-)=L, shielded|Spark F=Y/BR|'
          + 'Spark B=Y/O|Spark D=Y/P|Spark A=Y|Digital frequency in 1 (unconditioned)|Digital switched in 3=GY/V|'
          + 'Stepper IAC 1B=L/R|Stepper IAC 1A=L/W|Stepper IAC 2A=G/W|Stepper IAC 2B=G/R|'
          + 'Digital frequency in 1 (VR+)=V, shielded|Digital frequency in 1 (VR-)=W, shielded' },
      { label: 'Black', partNumber: '', description: '23-pin black plug', names: '',
        pins: 'PWM out 5=LG/R|PWM out 4=LG/O|Digital out 2=BR/L|Digital out 1=BR/V|Digital I/O 4=BR/P|'
          + 'Digital I/O 2=BR/O|Analog in 8=LL/V|-|-|Digital switched in 5=GY/O|Digital switched in 4=GY/P|'
          + 'Digital I/O 5=BR/R|Digital I/O 3=BR/G|Digital I/O 1=BR|+5V reference 2=GY/B|-|Sensor return=B/W|'
          + 'Sensor return=B/W|Sensor return=B/W|Sensor return=B/W|Sensor return=B/W|+5V reference 1=GY|-' },
    ],
  },
  {
    id: 'ecumaster-pmu-24', kind: 'power', maker: 'Ecumaster', name: 'PMU-24 DL',
    note: 'Battery power goes to the stud, not to this plug.',
    source: ['Pinout v1.3', 'https://www.ecumaster.com/files/PMU/PMU-24_Pinout_v1.3.pdf'],
    plugs: [
      { label: 'PMU', partNumber: '', description: 'Sicma / FCI, 39-pin', names: '',
        pins: 'Output O13|Output O12|Output O11|Output O10|Output O9|Input A9 / Output O17|+12V switched|'
          + 'Input A14 / Output O22|Output O8 (wipers)|Output O7|Output O6|Output O5|Output O4|Output O14|'
          + '+5V output|Input A2|Input A4|Input A6|Input A8|Input A11 / Output O19|Input A13 / Output O21|'
          + 'Input A16 / Output O24|CAN 1 high|CAN 2 high|Ground|Output O3|Output O15|Output O16|Input A1|'
          + 'Input A3|Input A5|Input A7|Input A10 / Output O18|Input A12 / Output O20|Input A15 / Output O23|'
          + 'CAN 1 low|CAN 2 low|Output O1|Output O2' },
      { label: 'stud', partNumber: '', description: 'Battery stud', names: '',
        pins: 'Battery +12V' },
    ],
  },
  {
    id: 'ecumaster-adu', kind: 'dash', maker: 'Ecumaster', name: 'ADU dash',
    note: 'The sheet does not say which screen sizes or revisions it covers. Compare it with the sheet for yours.',
    source: ['Pinout ADU, 2016', 'https://www.ecumaster.com/wp/wp-content/uploads/2016/11/Pinout-ADU.pdf'],
    plugs: [
      { label: 'ADU', partNumber: '', description: '35-pin plug', names: '',
        pins: 'USB ground|USB +5V|CAN 1 high|CAN 1 low|CAN 2 high|CAN 2 low|RS232 RX|RS232 TX|Sensor ground|'
          + '+5V output|+12V switched|Battery +12V|USB D-|USB D+|Analog in A5|Analog in A3|Analog in A1|'
          + 'Frequency / digital in D8|Frequency / digital in D6|Frequency / digital in D4|'
          + 'Frequency / digital in D2|Power ground|Ground|Analog in A8|Analog in A7|Analog in A6|Analog in A4|'
          + 'Analog in A2|Analog output|Frequency / digital in D7|Frequency / digital in D5|'
          + 'Frequency / digital in D3|Frequency / digital in D1|Aux 1|Aux 2' },
    ],
  },
  {
    id: 'motec-m130', kind: 'ecu', maker: 'MoTeC', name: 'M130',
    source: ['MoTeC M130 product page', 'https://www.motec.com.au/products/M130'],
    plugs: [
      { label: 'A', partNumber: '', description: 'Superseal 34-pin, keying 1, MoTeC 65044', names: 'A', superseal: true,
        pins: 'Half bridge output 2|Sensor 5V A|Low side ignition 1|Low side ignition 2|Low side ignition 3|'
          + 'Low side ignition 4|Low side ignition 5|Low side ignition 6|Sensor 5V B|Battery negative|'
          + 'Battery negative|Low side ignition 7|Low side ignition 8|Analog voltage 1|Analog voltage 2|'
          + 'Analog voltage 3|Analog voltage 4|Half bridge output 1|Peak hold injector 1|'
          + 'Peak hold injector 2|Peak hold injector 3|Peak hold injector 4|Low side injector 1|'
          + 'Low side injector 2|Analog voltage 5|Battery positive|Peak hold injector 5|'
          + 'Peak hold injector 6|Peak hold injector 7|Peak hold injector 8|Half bridge output 3|'
          + 'Half bridge output 4|Half bridge output 5|Half bridge output 6' },
      { label: 'B', partNumber: '', description: 'Superseal 26-pin, keying 1, MoTeC 65045', names: 'B', superseal: true,
        pins: 'Universal digital 1|Universal digital 2|Analog temperature 1|Analog temperature 2|'
          + 'Analog temperature 3|Analog temperature 4|Knock 1|Universal digital 3|Universal digital 4|'
          + 'Universal digital 5|Universal digital 6|Battery backup|Knock 2|Universal digital 7|Sensor 0V A|'
          + 'Sensor 0V B|CAN 1 high|CAN 1 low|Sensor 6.3V|Analog voltage 6|Analog voltage 7|'
          + 'Analog voltage 8|Ethernet transmit +|Ethernet transmit -|Ethernet receive +|Ethernet receive -' },
    ],
  },
  {
    id: 'motec-m150', kind: 'ecu', maker: 'MoTeC', name: 'M150',
    note: 'Plugs C and D match A and B of the M130.',
    source: ['M150 datasheet, 2015-05-01', 'https://cdn.shopify.com/s/files/1/0281/7343/4977/files/13150_m150_datasheet.pdf'],
    plugs: [
      { label: 'A', partNumber: '', description: 'Superseal 34-pin, keying 2, MoTeC 65067', names: 'A', superseal: true,
        pins: 'Analog temperature 5|Analog temperature 6|Analog voltage 15|Analog voltage 16|'
          + 'Analog voltage 17|Low side ignition 9|Low side ignition 10|Low side ignition 11|'
          + 'Low side ignition 12|Sensor 5V C|Narrowband lambda 1|Narrowband lambda 2|Knock 3|Knock 4|'
          + 'Digital 2|Digital 3|Digital 4|Sensor 5V C|Sensor 5V B|LIN|RS232 receive|RS232 transmit|'
          + 'Digital 1|Battery negative|Battery negative|Sensor 0V C|Sensor 0V C|CAN 3 high|CAN 3 low|'
          + 'CAN 2 high|CAN 2 low|Battery negative|Sensor 0V B|Sensor 0V A' },
      { label: 'B', partNumber: '', description: 'Superseal 26-pin, keying 3, MoTeC 65068', names: 'B', superseal: true,
        pins: 'Half bridge output 9|Half bridge output 10|Universal digital 8|Universal digital 9|'
          + 'Universal digital 10|Universal digital 11|Universal digital 12|Low side injector 5|'
          + 'Low side injector 3|Analog voltage 9|Analog voltage 10|Analog voltage 11|Battery positive|'
          + 'Low side injector 6|Low side injector 4|Analog voltage 12|Analog voltage 13|Analog voltage 14|'
          + 'Battery positive|Half bridge output 7|Half bridge output 8|Peak hold injector 9|'
          + 'Peak hold injector 10|Peak hold injector 11|Peak hold injector 12|Sensor 5V A' },
      { label: 'C', partNumber: '', description: 'Superseal 34-pin, keying 1, MoTeC 65044', names: 'C', superseal: true,
        pins: 'Half bridge output 2|Sensor 5V A|Low side ignition 1|Low side ignition 2|Low side ignition 3|'
          + 'Low side ignition 4|Low side ignition 5|Low side ignition 6|Sensor 5V B|Battery negative|'
          + 'Battery negative|Low side ignition 7|Low side ignition 8|Analog voltage 1|Analog voltage 2|'
          + 'Analog voltage 3|Analog voltage 4|Half bridge output 1|Peak hold injector 1|'
          + 'Peak hold injector 2|Peak hold injector 3|Peak hold injector 4|Low side injector 1|'
          + 'Low side injector 2|Analog voltage 5|Battery positive|Peak hold injector 5|'
          + 'Peak hold injector 6|Peak hold injector 7|Peak hold injector 8|Half bridge output 3|'
          + 'Half bridge output 4|Half bridge output 5|Half bridge output 6' },
      { label: 'D', partNumber: '', description: 'Superseal 26-pin, keying 1, MoTeC 65045', names: 'D', superseal: true,
        pins: 'Universal digital 1|Universal digital 2|Analog temperature 1|Analog temperature 2|'
          + 'Analog temperature 3|Analog temperature 4|Knock 1|Universal digital 3|Universal digital 4|'
          + 'Universal digital 5|Universal digital 6|Battery backup|Knock 2|Universal digital 7|Sensor 0V A|'
          + 'Sensor 0V B|CAN 1 high|CAN 1 low|Sensor 6.3V|Analog voltage 6|Analog voltage 7|'
          + 'Analog voltage 8|Ethernet transmit +|Ethernet transmit -|Ethernet receive +|Ethernet receive -' },
    ],
  },
  {
    id: 'link-g4x-furyx', kind: 'ecu', maker: 'Link', name: 'G4X FuryX',
    note: 'Wire colors are those of Link\'s own loom.',
    source: ['Link\'s G4X Fury wiring information', 'https://cdn.shopify.com/s/files/1/0811/8022/9941/files/Link-G4x-FuryWiringDiagram.pdf'],
    plugs: [
      { label: 'A', partNumber: '', description: 'Superseal 1.0, 34-pin, key A', names: 'A', superseal: true,
        pins: 'Injector 4=BR/O|Injector 3=BR/R|Injector 2=BR|Injector 1=BR/B|+14V in=R|+8V out=R/W|'
          + 'Shield / ground=G|Trigger 1=B|Trigger 2=R|Ignition 4=L/O|Ignition 3=L/R|Ignition 2=L/BR|'
          + 'Ignition 1=L|Analog volt 4=W/B|Temperature 1=Y|Temperature 2=Y/BR|Analog volt 1=Y/L|Aux 4=O|'
          + 'Aux 3=O/R|Aux 2=O/BR|Aux 1=O/B|Analog volt 2=W/BR|Digital 3=GY/R|Ground out=G|Ground=B|'
          + 'Aux 8=O/V|Aux 7=O/L|Aux 6=O/G|Aux 5=O/Y|Digital 1=GY/B|Digital 2=GY/BR|+5V out=R/L|'
          + 'Analog volt 3=Y/B|Ground=B' },
      { label: 'B', partNumber: '', description: 'Superseal 1.0, 34-pin, key B', names: 'B', superseal: true,
        pins: 'Injector 8=BR/V|Injector 7=BR/L|Injector 6=BR/G|Injector 5=BR/Y|E-throttle +14V in=R|'
          + 'Temperature 3=Y/R|Temperature 4=Y/O|Knock 2=W|Knock 1=W|Lambda heater=L/V|Lambda MES=L/B|'
          + 'Ignition 6=L/G|Ignition 5=L/Y|Lambda RE=L/W|Analog volt 6=W/R|Analog volt 7=W/O|'
          + 'Shield / ground=G|Aux 9=V|Digital 6=GY/G|Digital 5=GY/Y|Digital 4=GY/O|Ground out=G|'
          + 'Analog volt 8=W/Y|Analog volt 9=W/G|Ground=B|Aux 10=V/W|Digital 10 / CAN 2 high=GY/V|'
          + 'Digital 9 / CAN 2 low=GY/W|Digital 8=GY|Digital 7=GY/L|Lambda IPE=W/L|Lambda APE=W|'
          + 'Analog volt 5=Y/G|Ground=B' },
    ],
  },
  {
    id: 'link-g4x-xtremex', kind: 'ecu', maker: 'Link', name: 'G4X XtremeX',
    note: 'Wire colors are those of Link\'s own loom.',
    source: ['Link\'s G4X Xtreme wiring information', 'https://cdn.shopify.com/s/files/1/0811/8022/9941/files/XtremeXWiringPinout.pdf'],
    plugs: [
      { label: 'A', partNumber: '', description: 'Superseal 1.0, 34-pin, key A', names: 'A', superseal: true,
        pins: 'Injector 4=BR/O|Injector 3=BR/R|Injector 2=BR|Injector 1=BR/B|+14V in=R|+8V out=R/W|'
          + 'Shield / ground=G|Trigger 1=B|Trigger 2=R|Ignition 4=L/O|Ignition 3=L/R|Ignition 2=L/BR|'
          + 'Ignition 1=L|Analog volt 4=W/B|Temperature 1=Y|Temperature 2=Y/BR|Analog volt 1=Y/L|Aux 4=O|'
          + 'Aux 3=O/R|Aux 2=O/BR|Aux 1=O/B|Analog volt 2=W/BR|Digital 3=GY/R|Ground out=G|Ground=B|'
          + 'Aux 8=O/V|Aux 7=O/L|Aux 6=O/G|Aux 5=O/Y|Digital 1=GY/B|Digital 2=GY/BR|+5V out=R/L|'
          + 'Analog volt 3=Y/B|Ground=B' },
      { label: 'B', partNumber: '', description: 'Superseal 1.0, 34-pin, key B', names: 'B', superseal: true,
        pins: 'Injector 8=BR/V|Injector 7=BR/L|Injector 6=BR/G|Injector 5=BR/Y|E-throttle +14V in=R|'
          + 'Temperature 3=Y/R|Temperature 4=Y/O|Knock 2=W|Knock 1=W|Ignition 8=L/V|Ignition 7=L/B|'
          + 'Ignition 6=L/G|Ignition 5=L/Y|-|Analog volt 6=W/R|Analog volt 7=W/O|Shield / ground=G|Aux 9=V|'
          + 'Digital 6=GY/G|Digital 5=GY/Y|Digital 4=GY/O|Ground out=G|Analog volt 8=W/Y|Analog volt 9=W/G|'
          + 'Ground=B|Aux 10=V/W|Digital 10 / CAN 2 high=GY/V|Digital 9 / CAN 2 low=GY/W|Digital 8=GY|'
          + 'Digital 7=GY/L|Analog volt 10=W/L|Analog volt 11=W|Analog volt 5=Y/G|Ground=B' },
    ],
  },
  {
    id: 'link-g4x-stormx', kind: 'ecu', maker: 'Link', name: 'G4X StormX',
    note: 'Wire colors are those of Link\'s own loom.',
    source: ['Link\'s G4X Storm wiring information', 'https://cdn.shopify.com/s/files/1/0811/8022/9941/files/StormXWiringPinout.pdf'],
    plugs: [
      { label: 'A', partNumber: '', description: 'Superseal 1.0, 34-pin, key A', names: 'A', superseal: true,
        pins: 'Injector 4=BR/O|Injector 3=BR/R|Injector 2=BR|Injector 1=BR/B|+14V in=R|+8V out=R/W|'
          + 'Shield / ground=G|Trigger 1=B|Trigger 2=R|Ignition 4=L/O|Ignition 3=L/R|Ignition 2=L/BR|'
          + 'Ignition 1=L|Analog volt 4=W/B|Temperature 1=Y|Temperature 2=Y/BR|Analog volt 1=Y/L|Aux 4=O|'
          + 'Aux 3=O/R|Aux 2=O/BR|Aux 1=O/B|Analog volt 2=W/BR|Digital 3=GY/R|Ground out=G|Ground=B|'
          + 'Aux 8=O/V|Aux 7=O/L|Aux 6=O/G|Aux 5=O/Y|Digital 1=GY/B|Digital 2=GY/BR|+5V out=R/L|'
          + 'Analog volt 3=Y/B|Ground=B' },
      { label: 'B', partNumber: '', description: 'Superseal 1.0, 34-pin, key B', names: 'B', superseal: true,
        pins: 'Injector 8=BR/V|Injector 7=BR/L|Injector 6=BR/G|Injector 5=BR/Y|-|Temperature 3=Y/R|-|'
          + 'Knock 2=W|Knock 1=W|Ignition 8=L/V|Ignition 7=L/B|Ignition 6=L/G|Ignition 5=L/Y|-|'
          + 'Analog volt 6=W/R|Analog volt 7=W/O|Shield / ground=G|-|Digital 6=GY/G|Digital 5=GY/Y|'
          + 'Digital 4=GY/O|Ground out=G|Analog volt 8=W/Y|-|Ground=B|-|CAN 2 high=GY/V|CAN 2 low=GY/W|'
          + 'Digital 8=GY|Digital 7=GY/L|-|-|Analog volt 5=Y/G|Ground=B' },
    ],
  },
  {
    id: 'link-g5-voodoo-pro', kind: 'ecu', maker: 'Link', name: 'G5 Voodoo Pro',
    note: 'The first Voodoo Pro, not V2. Wire colors are those of Link\'s own loom.',
    source: ['Quick start guide, version 1.0', 'https://cdn.shopify.com/s/files/1/0811/8022/9941/files/G5-Voodoo-Pro-WiringPinout.pdf'],
    plugs: [
      { label: 'A', partNumber: '', description: 'Superseal 1.0, 34-pin, key A', names: 'A', superseal: true,
        pins: 'Injector 4=BR/O|Injector 3=BR/R|Injector 2=BR|Injector 1=BR/B|+14V in=R|Ignition switch=R/W|'
          + 'Shield / sensor ground=G|Trigger 1=B|Trigger 2=R|Ignition 4=L/O|Ignition 3=L/R|Ignition 2=L/BR|'
          + 'Ignition 1=L|Analog volt 4=W/B|Temperature 1=Y|Temperature 2=Y/BR|Analog volt 1=Y/L|Aux 4=O|'
          + 'Aux 3=O/R|Aux 2=O/BR|Aux 1=O/B|Analog volt 2=W/BR|Digital 3=GY/R|Sensor ground=G|Ground=B|'
          + 'Aux 8=O/V|Aux 7=O/L|Aux 6=O/G|Aux 5=O/Y|Digital 1=GY/B|Digital 2=GY/BR|+5V out=R/L|'
          + 'Analog volt 3=Y/B|Ground=B' },
      { label: 'B', partNumber: '', description: 'Superseal 1.0, 34-pin, key B', names: 'B', superseal: true,
        pins: 'Injector 8=BR/V|Injector 7=BR/L|Injector 6=BR/G|Injector 5=BR/Y|E-throttle +14V in=R|'
          + 'Temperature 3=Y/R|Temperature 4=Y/O|Knock 2=W|Knock 1=W|Ignition 8=L/V|Ignition 7=L/B|'
          + 'Ignition 6=L/G|Ignition 5=L/Y|Analog volt 14=L/W|Analog volt 6=W/R|Analog volt 7=W/O|'
          + 'Shield / ground=G|Aux 9 (H-bridge)=V|Digital 6=GY/G|Digital 5=GY/Y|Digital 4=GY/O|Ground out=G|'
          + 'Analog volt 8=W/Y|Analog volt 9=W/G|Ground=B|Aux 10 (H-bridge)=V/W|Digital 10=GY/V|'
          + 'Digital 9=GY/W|Digital 8=GY|Digital 7=GY/L|Analog volt 10=W/L|Analog volt 11=W|'
          + 'Analog volt 5=Y/G|Ground=B' },
      { label: 'E', partNumber: '', description: 'Superseal 1.0, 26-pin', names: 'E', superseal: true,
        pins: 'Injector 12|Injector 11|Injector 10|Injector 9|CAN 2 high|CAN 2 low|Ground|'
          + 'Injector 16 / Ignition 12|Injector 15 / Ignition 11|Injector 14 / Ignition 10|'
          + 'Injector 13 / Ignition 9|Analog volt 12|Analog volt 13|Aux 11 (H-bridge)|'
          + 'Aux 13 / Lambda 1 heater|Lambda 1 RE|Lambda 1 IPE|Lambda 1 APE|Lambda 1 MES|Aux 12 (H-bridge)|'
          + 'Ground|Aux 14 / Lambda 2 heater|Lambda 2 RE|Lambda 2 IPE|Lambda 2 APE|Lambda 2 MES' },
    ],
  },
  {
    id: 'link-g5-voodoo-neo-4', kind: 'ecu', maker: 'Link', name: 'G5 Voodoo Neo 4',
    note: 'Wire colors are those of Link\'s own loom. B5 has to be fed for the H-bridges to work, and A6 has to be switched power.',
    source: ['Link knowledge base, G5 Voodoo Neo pinouts', 'https://kb.linkecu.com/ecu-kb/latest/g5-voodoo-neo-pinouts'],
    plugs: [
      { label: 'A', partNumber: '', description: 'Superseal 1.0, 34-pin, key A', names: 'A', superseal: true,
        pins: 'Injector 4=BR/O|Injector 3=BR/R|Injector 2=BR|Injector 1=BR/B|+14V in=R|Ignition switch=R/W|'
          + 'Shield ground=G|Trigger 1=B|Trigger 2=R|Ignition 4=L/O|Ignition 3=L/R|Ignition 2=L/BR|'
          + 'Ignition 1=L|Analog / digital 1=W/B|Temperature 1=Y|Temperature 2=Y/BR|Analog volt 1=Y/L|'
          + 'Aux 3 / H-bridge 1=O|Aux 7 / Digital 7=O/R|Aux 2=O/BR|Aux 1=O/B|Analog volt 2=W/BR|'
          + 'Digital 3=GY/R|Sensor ground=G|Ground=B|Aux 4 / H-bridge 1=O/V|Aux 10 / Digital 10=O/L|'
          + 'Aux 9 / Digital 9=O/G|Aux 8 / Digital 8=O/Y|Digital 1=GY/B|Digital 2=GY/BR|+5V out=R/L|'
          + 'Analog volt 3=Y/B|Ground=B' },
      { label: 'B', partNumber: '', description: 'Superseal 1.0, 34-pin, key B', names: 'B', superseal: true,
        pins: 'Injector 8=BR/V|Injector 7=BR/L|Injector 6=BR/G|Injector 5=BR/Y|E-throttle +14V in=R|'
          + 'Temperature 3=Y/R|Temperature 4=Y/O|Knock 2=W|Knock 1=W|Lambda heater=L/V|Lambda MES=L/B|'
          + 'Ignition 6=L/G|Ignition 5=L/Y|Lambda RE=L/W|Analog / digital 3=W/R|Analog / digital 4=W/O|'
          + 'Shield ground=G|Aux 5 / H-bridge 2=V|Digital 6=GY/G|Digital 5 / K-Line=GY/Y|Digital 4=GY/O|'
          + 'Sensor ground=G|Analog / digital 5=W/Y|Analog / digital 6=W/G|Ground=B|Aux 6 / H-bridge 2=V/W|'
          + 'CAN 2 high=GY/V|CAN 2 low=GY/W|Aux 12=GY|Aux 11=GY/L|Lambda IPE=W/L|Lambda APE=W|'
          + 'Analog / digital 2=Y/G|Ground=B' },
      { label: 'CAN 1', partNumber: 'SF610B/P4', description: 'WEiPU, 4-pin', names: '',
        pins: 'Ground=B|CAN 1 low=G|CAN 1 high=W|+14V out, 3 A=R' },
    ],
  },
  {
    id: 'link-g5-voodoo-neo-6', kind: 'ecu', maker: 'Link', name: 'G5 Voodoo Neo 6',
    note: 'Wire colors are those of Link\'s own loom. B5 has to be fed for the H-bridges to work, and A6 has to be switched power.',
    source: ['Link knowledge base, G5 Voodoo Neo pinouts', 'https://kb.linkecu.com/ecu-kb/latest/g5-voodoo-neo-pinouts'],
    plugs: [
      { label: 'A', partNumber: '', description: 'Superseal 1.0, 34-pin, key A', names: 'A', superseal: true,
        pins: 'Injector 4=BR/O|Injector 3=BR/R|Injector 2=BR|Injector 1=BR/B|+14V in=R|Ignition switch=R/W|'
          + 'Shield ground=G|Trigger 1=B|Trigger 2=R|Ignition 4=L/O|Ignition 3=L/R|Ignition 2=L/BR|'
          + 'Ignition 1=L|Analog / digital 1=W/B|Temperature 1=Y|Temperature 2=Y/BR|Analog volt 1=Y/L|'
          + 'Aux 3 / H-bridge 1=O|Injector 9 / Digital 7=O/R|Aux 2=O/BR|Aux 1=O/B|Analog volt 2=W/BR|'
          + 'Digital 3=GY/R|Sensor ground=G|Ground=B|Aux 4 / H-bridge 1=O/V|Injector 12 / Digital 10=O/L|'
          + 'Injector 11 / Digital 9=O/G|Injector 10 / Digital 8=O/Y|Digital 1=GY/B|Digital 2=GY/BR|'
          + '+5V out=R/L|Analog volt 3=Y/B|Ground=B' },
      { label: 'B', partNumber: '', description: 'Superseal 1.0, 34-pin, key B', names: 'B', superseal: true,
        pins: 'Injector 8=BR/V|Injector 7=BR/L|Injector 6=BR/G|Injector 5=BR/Y|E-throttle +14V in=R|'
          + 'Temperature 3=Y/R|Temperature 4=Y/O|Knock 2=W|Knock 1=W|Lambda heater=L/V|Lambda MES=L/B|'
          + 'Ignition 6=L/G|Ignition 5=L/Y|Lambda RE=L/W|Analog / digital 3=W/R|Analog / digital 4=W/O|'
          + 'Shield ground=G|Aux 5 / H-bridge 2=V|Digital 6=GY/G|Digital 5 / K-Line=GY/Y|Digital 4=GY/O|'
          + 'Sensor ground=G|Analog / digital 5=W/Y|Analog / digital 6=W/G|Ground=B|Aux 6 / H-bridge 2=V/W|'
          + 'CAN 2 high=GY/V|CAN 2 low=GY/W|Ignition 8=GY|Ignition 7=GY/L|Lambda IPE=W/L|Lambda APE=W|'
          + 'Analog / digital 2=Y/G|Ground=B' },
      { label: 'CAN 1', partNumber: 'SF610B/P4', description: 'WEiPU, 4-pin', names: '',
        pins: 'Ground=B|CAN 1 low=G|CAN 1 high=W|+14V out, 3 A=R' },
    ],
  },
  {
    id: 'fueltech-ft700', kind: 'ecu', maker: 'FuelTech', name: 'FT700 and FT700PLUS', short: 'FT700',
    note: 'Wire colors are those of FuelTech\'s own harness. FuelTech wants the grounds run straight to the battery, and says not to use the shields as the ground of Hall sensors.',
    source: ['FuelTech FT700 pinout', 'https://files.fueltech.com.br/manual/Ingles/Pinout_EN.pdf'],
    plugs: [
      { label: 'A', partNumber: '', description: '34-pin', names: 'A', superseal: true,
        pins: 'Blue output 1=L|Blue output 2=L|Blue output 3=L|Blue output 4=L|Blue output 5=L|'
          + 'Blue output 6=L|Blue output 7=L|Blue output 8=L|Blue output 9=L|Blue output 10=L|'
          + 'Blue output 11=L|Blue output 12=L|Blue output 13=L|Blue output 14=L|Blue output 15=L|'
          + 'Blue output 16=L|Power ground=B/W|Gray output 1=GY|Gray output 2=GY|Gray output 3=GY|'
          + 'Gray output 4=GY|Gray output 5=GY|Gray output 6=GY|Gray output 7=GY|Gray output 8=GY|'
          + 'Yellow output 1=Y|Yellow output 2=Y|Yellow output 3=Y|Yellow output 4=Y|Yellow output 5=Y|'
          + 'Yellow output 6=Y|Yellow output 7=Y|Yellow output 8=Y|+12V from relay=R' },
      { label: 'B', partNumber: '', description: '34-pin', names: 'B', superseal: true,
        pins: 'RPM signal=R, shielded|RPM sensor reference (magnetic)=W, shielded|Cam sync signal=R, shielded|'
          + 'Cam sync reference=W, shielded|White input 1=W|White input 2=W|White input 3=W|White input 4=W|'
          + 'White input 5=W|Battery negative=B|CAN A low=Y/L|CAN A high=W/R|White input 6=W|'
          + 'White input 7=W|White input 8=W|White input 9=W|White input 10=W|Power ground=B/W|'
          + 'Power ground=B/W|CAN B high=W/R|White input 11=W|White input 12=W|White input 13=W|'
          + 'White input 14=W|White input 15=W|+12V from relay=R|+5V out for sensors=G/R|CAN B low=Y/L|'
          + 'Sensor ground=G/B|White input 16=W|White input 17=W|White input 18=W|White input 19=W|'
          + 'White input 20=W' },
      { label: 'C', partNumber: '', description: '26-pin, optional', names: 'C', superseal: true,
        pins: '+12V from relay=R|+12V from relay=R|+12V from relay=R|Gray output 9=GY|Gray output 10=GY|'
          + 'Gray output 11=GY|Gray output 12=GY|Yellow output 9=Y|Yellow output 10=Y|Yellow output 11=Y|'
          + 'Yellow output 12=Y|Yellow output 13=Y|Yellow output 14=Y|Yellow output 15=Y|Yellow output 16=Y|'
          + 'Yellow output 17=Y|Yellow output 18=Y|CAN C high=W/R|CAN C low=L/Y|Yellow output 19=Y|'
          + 'Yellow output 20=Y|Yellow output 21 / O2 heater 1 supply=Y|'
          + 'Yellow output 22 / O2 heater 2 supply=Y|Battery negative=B|Battery negative=B|'
          + 'Battery negative=B' },
      { label: 'D', partNumber: '', description: '26-pin, optional', names: 'D', superseal: true,
        pins: 'Frequency 1 +=R, shielded|Frequency 1 -=W, shielded|Frequency 2 +=R, shielded|'
          + 'Frequency 2 -=W, shielded|Frequency 3 +=R, shielded|Frequency 3 -=W, shielded|'
          + 'Frequency 4 +=R, shielded|Frequency 4 -=W, shielded|High speed input 1=P|High speed input 2=P|'
          + 'High speed input 3=P|High speed input 4=P|High speed input 5=P|High speed input 6=P|'
          + 'High speed input 7=P|High speed input 8=P|O2 1 signal=BR|O2 1 ground=Y|O2 1 IP=R|'
          + 'O2 1 calibration resistor=O|O2 1 heater negative=L|O2 2 signal=BR|O2 2 ground=Y|O2 2 IP=R|'
          + 'O2 2 calibration resistor=O|O2 2 heater negative=L' },
      { label: 'M', partNumber: '', description: '14-pin, optional', names: 'M',
        pins: 'Ethernet +=O|CAN D high=W/R|Right microphone=B/W, shielded|Right speaker=B/W, shielded|'
          + 'Microphone ground=B|Video 2 ground=B|Video 2=B/W, shielded|Ethernet -=G|CAN D low=Y/L|'
          + 'Left microphone=B/W, shielded|Left speaker=B/W, shielded|Speaker ground=B|Video 1 ground=B|'
          + 'Video 1=B/W, shielded' },
    ],
  },
  {
    id: 'microsquirt-v3', kind: 'ecu', maker: 'MegaSquirt', name: 'MicroSquirt V3',
    note: 'The spark outputs are logic level: they need an igniter or coils with one built in. Wire colors are those of the harness in the manual.',
    source: ['MicroSquirt hardware manual 3.4, 2016-01-19', 'https://cdn.shopify.com/s/files/1/0721/7853/2628/files/Microsquirt_Hardware-3.4.pdf'],
    plugs: [
      { label: '35-pin', partNumber: '', description: 'AMPSEAL 35-pin', names: '', like: '776164-1',
        pins: '+12V in=R|CAN high=L/Y|CAN low=L/R|VR2 + (cam)|Spare analog 2 (MAF)=P/B|Flex fuel=V/W|'
          + 'Idle valve=G|Fuel pump relay=V|Injector bank 1=G|Injector bank 2=L|Spark B (logic)=W/R|'
          + 'Spark A (logic)=W|RS232 RX|RS232 TX|Bootloader=V/B|Spare relay output (ALED)=Y/B|'
          + 'Spare relay output (WLED)=Y/W|Sensor ground, not installed|Serial ground|Sensor ground=W/B|'
          + 'VR2 - (cam)|Power ground=B|Power ground=B|MAP=G/R|Coolant temperature=Y|'
          + 'Intake air temperature=O|TPS=L|+5V for TPS=GY|Spare analog=O/G|Opto + (coil negative)=GY/R|'
          + 'Opto - (coil negative)=GY/B|VR1 + (crank)|VR1 - (crank)|O2 sensor=P|Tachometer=G/Y' },
    ],
  },
  {
    id: 'speeduino-v04', kind: 'ecu', maker: 'Speeduino', name: 'v0.4 board', short: 'Speeduino v0.4',
    note: 'The 12 V supply goes to its own terminal on the board. Boards before 0.4.4b have a proto area on pins 14 to 18. The ignition outputs are logic level, not for driving a coil directly.',
    source: ['Speeduino wiki, V0.4 board', 'https://github.com/speeduino/wiki.js/blob/master/boards/V04.md'],
    plugs: [
      { label: 'IDC40', partNumber: '', description: '40-pin IDC, main connector', names: '',
        pins: 'Injector 1|Injector 2|Injector 3|Injector 3|Injector 4|Injector 4|Ignition 1|Ignition 4|Ground|'
          + 'Ground|MAP|Ground|+5V|Flex fuel (0.4.4b and later)|Fan (0.4.4b and later)|'
          + 'Fuel pump (0.4.4b and later)|Tachometer (0.4.4b and later)|Clutch (0.4.4b and later)|'
          + 'Coolant temperature|Intake air temperature|O2 sensor|TPS|Ground|Cam / VR2 +|Crank / VR1 +|'
          + 'VR2 - (not for Hall sensors)|VR1 - (not for Hall sensors)|+5V|Idle stepper 2B|Idle stepper 2A|'
          + 'Idle stepper 1A|Idle stepper 1B|Ignition 3|Ignition 2|Boost|Idle 2 (3-wire valves)|PWM idle|'
          + 'VVT|Injector 2|Injector 1' },
    ],
  },
  {
    id: 'motec-pdm15', kind: 'power', maker: 'MoTeC', name: 'PDM15',
    note: 'Outputs 1 to 8 come out on two pins each: wire both for the full 20 A.',
    source: ['PDM15 datasheet, 2023-06-07', 'https://cdn.shopify.com/s/files/1/0796/0503/9426/files/CDS14104_PDM15_Power_Distribution_Module.pdf'],
    plugs: [
      { label: 'A', partNumber: '', description: 'Superseal 34-pin, keying 1, MoTeC 65044', names: 'A', superseal: true,
        pins: '20 A output 1|8 A output 9|20 A output 2|8 A output 10|20 A output 3|8 A output 11|'
          + '20 A output 4|8 A output 12|20 A output 5|20 A output 1|8 A output 13|20 A output 2|'
          + '8 A output 14|20 A output 3|8 A output 15|20 A output 4|20 A output 5|-|Digital in 2|-|'
          + 'Digital in 4|-|Digital in 7|-|-|Battery negative|Digital in 1|0 V|Digital in 3|Digital in 5|'
          + 'Digital in 6|Digital in 8|Digital in 9|Digital in 10' },
      { label: 'B', partNumber: '', description: 'Superseal 26-pin, keying 1, MoTeC 65045', names: 'B', superseal: true,
        pins: '-|-|20 A output 6|-|20 A output 7|-|20 A output 8|-|20 A output 6|-|20 A output 7|-|'
          + '20 A output 8|-|Digital in 13|-|Digital in 15|Battery negative|-|Digital in 11|Digital in 12|'
          + '0 V|Digital in 14|Digital in 16|CAN low|CAN high' },
      { label: 'Stud', partNumber: '', description: 'M6 stud, eyelet and nut', names: 'C',
        pins: 'Battery positive' },
    ],
  },
  {
    id: 'motec-pdm30', kind: 'power', maker: 'MoTeC', name: 'PDM30',
    note: 'Outputs 1 to 8 come out on two pins each: wire both for the full 20 A.',
    source: ['PDM30 datasheet, 2023-06-07', 'https://cdn.shopify.com/s/files/1/0796/0503/9426/files/CDS14103_PDM30_Power_Distribution_Module.pdf'],
    plugs: [
      { label: 'A', partNumber: '', description: 'Superseal 34-pin, keying 1, MoTeC 65044', names: 'A', superseal: true,
        pins: '20 A output 1|8 A output 9|20 A output 2|8 A output 10|20 A output 3|8 A output 11|'
          + '20 A output 4|8 A output 12|20 A output 5|20 A output 1|8 A output 13|20 A output 2|'
          + '8 A output 14|20 A output 3|8 A output 15|20 A output 4|20 A output 5|8 A output 16|'
          + 'Digital in 2|8 A output 17|Digital in 4|8 A output 18|Digital in 7|8 A output 19|8 A output 20|'
          + 'Battery negative|Digital in 1|0 V|Digital in 3|Digital in 5|Digital in 6|Digital in 8|'
          + 'Digital in 9|Digital in 10' },
      { label: 'B', partNumber: '', description: 'Superseal 26-pin, keying 1, MoTeC 65045', names: 'B', superseal: true,
        pins: '8 A output 21|8 A output 22|20 A output 6|8 A output 23|20 A output 7|8 A output 24|'
          + '20 A output 8|8 A output 25|20 A output 6|8 A output 26|20 A output 7|8 A output 27|'
          + '20 A output 8|8 A output 28|Digital in 13|8 A output 29|Digital in 15|Battery negative|'
          + '8 A output 30|Digital in 11|Digital in 12|0 V|Digital in 14|Digital in 16|CAN low|CAN high' },
      { label: 'Stud', partNumber: '', description: 'M6 stud, eyelet and nut', names: 'C',
        pins: 'Battery positive' },
    ],
  },
  {
    id: 'motec-c125', kind: 'dash', maker: 'MoTeC', name: 'C125',
    note: 'The analog inputs and aux outputs need MoTeC\'s I/O upgrade.',
    source: ['MoTeC C125 product page', 'https://www.motec.com.au/products/C125'],
    plugs: [
      { label: '34-pin', partNumber: '', description: 'Superseal 34-pin, keying 1, MoTeC 65044', names: '', superseal: true,
        pins: 'Ethernet transmit -|Ethernet transmit +|Analog voltage 1 (I/O upgrade)|'
          + 'Analog voltage 2 (I/O upgrade)|Analog voltage 3 (I/O upgrade)|Analog voltage 4 (I/O upgrade)|'
          + 'Sensor 8V|Sensor 5V|Sensor 0V|Ethernet receive -|Ethernet receive +|'
          + 'Analog voltage 5 (I/O upgrade)|Analog voltage 6 (I/O upgrade)|Digital in 1|Digital in 2|'
          + 'Analog temperature 1 (I/O upgrade)|Analog temperature 2 (I/O upgrade)|CAN 1 low|CAN 1 high|'
          + 'RS232-1 transmit|Speed 1|Speed 2|Speed 3|Video in 1|RS232-2 receive|CAN 2 low / RS232 ground|'
          + 'CAN 2 high / RS232 receive|RS232-1 receive|Aux output 1 (I/O upgrade)|'
          + 'Aux output 2 (I/O upgrade)|Aux output 3 (I/O upgrade)|Aux output 4 (I/O upgrade)|'
          + 'Battery positive|Battery negative' },
    ],
  },
  {
    id: 'motec-c1212', kind: 'dash', maker: 'MoTeC', name: 'C1212',
    note: 'The analog inputs, aux outputs and video input need MoTeC\'s I/O upgrade.',
    source: ['C1212 datasheet, 2016-06-28', 'https://cdn.shopify.com/s/files/1/0798/0249/files/18054_C1212_Display_Logger_Datasheet_1.pdf'],
    plugs: [
      { label: '34-pin', partNumber: '', description: 'Superseal 34-pin, keying 1, MoTeC 65044', names: '', superseal: true,
        pins: 'Ethernet transmit -|Ethernet transmit +|Analog voltage 1 (I/O upgrade)|'
          + 'Analog voltage 2 (I/O upgrade)|Analog voltage 3 (I/O upgrade)|Analog voltage 4 (I/O upgrade)|'
          + 'Sensor 8V|Sensor 5V|Sensor 0V / video ground|Ethernet receive -|Ethernet receive +|'
          + 'Analog voltage 5 (I/O upgrade)|Analog voltage 6 (I/O upgrade)|Digital in 1|Digital in 2|'
          + 'Analog temperature 1 (I/O upgrade)|Analog temperature 2 (I/O upgrade)|CAN 1 low|CAN 1 high|'
          + 'RS232-1 transmit|Speed 1|Speed 2|Speed 3|Video in 1 (I/O upgrade)|RS232-2 receive|'
          + 'CAN 2 low / RS232 ground|CAN 2 high / RS232 receive|RS232-1 receive|Aux output 1 (I/O upgrade)|'
          + 'Aux output 2 (I/O upgrade)|Aux output 3 (I/O upgrade)|Aux output 4 (I/O upgrade)|'
          + 'Battery positive|Battery negative' },
    ],
  },
  {
    id: 'aim-pdm08', kind: 'power', maker: 'AiM', name: 'PDM08',
    note: 'Power outs 1 and 8 have two pins each. Out 1 is rated up to 25 A, out 8 up to 20 A with a series diode inside. The display and USB sockets are not here.',
    source: ['PDM08 technical sheet 1.15', 'https://dwls.aim-sportline.com/technical-sheets/aim_pdm08_tech_sheet.pdf'],
    plugs: [
      { label: '35-pin', partNumber: '776164-1', description: 'AMPSEAL 35-pin, black', names: '', like: '776164-1',
        pins: 'Power out 1|Power out 2|CAN AiM high|Power out 3|CAN ECU low|Power out 4|Power out 5|'
          + 'Channel in 1|Power out 6|Channel in 2|Power out 7|Power out 8|Power out 1|+Vb ext CAN|'
          + 'CAN AiM low|CAN ECU high|Ground|CAN 2 low|CAN 2 high|Channel in 3|Channel in 4|+5V reference|'
          + 'Power out 8|LIN|Ignition switch|+Vb out CAN|Ground|Speed 1|Speed 2|Channel in 5|+5V reference|'
          + '+Vb out|Channel in 6|Ground|Ground' },
      { label: 'Battery', partNumber: '', description: 'Amphenol Surlok, 100 A', names: '',
        pins: 'Battery, 9 to 15 V' },
    ],
  },
  {
    id: 'aim-pdm32', kind: 'power', maker: 'AiM', name: 'PDM32',
    note: 'High power out 1 has a series diode inside. The display, USB and video sockets are not here.',
    source: ['PDM32 technical sheet 1.18', 'https://dwls.aim-sportline.com/technical-sheets/aim_pdm32_tech_sheet.pdf'],
    plugs: [
      { label: 'Black', partNumber: '776164-1', description: 'AMPSEAL 35-pin, black', names: '', like: '776164-1',
        pins: 'High power out 1|Mid power out 1|Mid power out 2|Mid power out 3|Mid power out 4|'
          + 'Mid power out 5|Mid power out 6|Mid power out 7|Mid power out 8|Ground|CAN AiM low|'
          + 'High power out 2|High power out 1|Low power out 1|Low power out 2|Low power out 3|'
          + 'Low power out 4|Low power out 5|Low power out 6|Low power out 7|Low power out 8|CAN AiM high|'
          + 'High power out 2|High power out 3|High power out 3|Channel in 11|Channel in 12|CAN 2 high|'
          + 'CAN 2 low|CAN ECU high / RS232 TX|CAN ECU low / RS232 RX|+Vb ext CAN|+Vb out CAN|'
          + 'High power out 4|High power out 4' },
      { label: 'Gray', partNumber: '776164-4', description: 'AMPSEAL 35-pin, gray', names: '', like: '776164-4',
        pins: 'Half bridge out 1|Half bridge out 1|Low power out 9|Mid power out 9|Mid power out 10|'
          + 'Low power out 10|Low power out 11|Mid power out 11|Mid power out 12|Low power out 12|'
          + 'Half bridge out 2|Half bridge out 2|Power ground|Power ground|LIN|+5V analog reference|+Vb out|'
          + 'Ground|Speed 2|Speed 1|Channel in 9|Channel in 10|Ignition switch|Half bridge out 3|'
          + 'Half bridge out 3|Channel in 1|Channel in 2|Channel in 3|Channel in 4|Channel in 5|'
          + 'Channel in 6|Channel in 7|Channel in 8|Half bridge out 4|Half bridge out 4' },
      { label: 'Battery', partNumber: '', description: 'Amphenol Surlok, 120 A', names: '',
        pins: 'Battery, 9 to 15 V' },
    ],
  },
  {
    id: 'link-razor-pdm', kind: 'power', maker: 'Link', name: 'Razor PDM',
    note: 'Each high power output uses two pins. The two battery terminals are M6 studs and are not here.',
    source: ['Link knowledge base, Razor PDM pinout', 'https://kb.linkecu.com/pdm-kb/latest/circuit-breaker-preset'],
    plugs: [
      { label: '26-pin', partNumber: '', description: 'Superseal 1.0, 26-pin, Link C plug', names: '', superseal: true,
        pins: 'High power out 2|-|CAN high|Ignition switch|Sensor 5V|Sensor ground|High power out 3|'
          + 'High power out 2|-|CAN low|Sensor 5V|Sensor ground|High power out 3|High power out 1|ADIO 2|'
          + 'ADIO 4|ADIO 6|ADIO 8|High power out 4|High power out 1|ADIO 1|ADIO 3|ADIO 5|ADIO 7|-|'
          + 'High power out 4' },
    ],
  },
  {
    id: 'maxxecu-pdm20', kind: 'power', maker: 'MaxxECU', name: 'PDM20',
    note: 'MaxxECU allows 10 A a pin: wire all the pins of an output for its full current. Keep its sensor ground apart from the ECU\'s.',
    source: ['MaxxECU PDM20 documentation', 'https://www.maxxecu.com/webhelp/wirings-maxxecu_pdm20.html'],
    plugs: [
      { label: '1', partNumber: '4-1437290-0', description: 'Superseal 1.0, 34-pin', names: '', like: '4-1437290-0',
        pins: 'Out 1|Out 2|Out 3|Out 4|Out 5|Out 6|Out 7|Out 8|Out 19|Out 1|Out 2|Out 3|Out 4|Out 5|Out 6|'
          + 'Out 7|Out 8|Out 1|Out 2|Out 3|Out 4|Out 5|Out 6|Out 7|Out 8|Chassis ground|Chassis ground|'
          + 'Chassis ground|Chassis ground|Chassis ground|Out 20|Out 20|Out 18|Out 18' },
      { label: '2', partNumber: '3-1437290-7', description: 'Superseal 1.0, 26-pin', names: '', like: '3-1437290-7',
        pins: 'Out 9|Out 10|Out 11|Out 12|Out 13|Out 14|Out 15|Out 9|Out 10|Out 11|Out 12|Out 13|Out 14|'
          + 'Analog in 1 (key in)|Analog in 2|Analog in 3|Analog in 4|CAN low|Out 16|Analog in 5|'
          + 'Analog in 6|Analog in 7|+5V sensor supply|Sensor ground|CAN high|Out 17' },
      { label: 'Battery', partNumber: '', description: 'M6 screw', names: '',
        pins: 'Battery positive' },
    ],
  },
  {
    id: 'ecumaster-gdi-driver', kind: 'ecu', maker: 'Ecumaster', name: 'GDI Driver',
    note: 'Ecumaster asks for 18 AWG on supply and power ground, and 20 AWG to the injectors and pumps.',
    source: ['GDI Driver pinout v1.1, 2025-09-18', 'https://ecumaster.com/files/devices/GDIDriver/GDI_Driver_Pinout.pdf'],
    plugs: [
      { label: 'A', partNumber: '1473416-2', description: 'Superseal 1.0, 26-pin', names: 'A', superseal: true,
        pins: 'Injectors C and D high side|Injectors A and B high side|Injector D low side|'
          + 'Injector C low side|Injector B low side|Injector A low side|Pump 1 low side|Pump 1 control|'
          + 'Injector D control|Injector C control|Injector B control|Injector A control|Pump 1 high side|'
          + 'Power ground|Analog out 4|Analog out 3|Analog out 2|Analog out 1|+12V supply|Power ground|'
          + '+5V source|Analog ground|Digital ground|SENT 1|SENT 2|+12V supply' },
      { label: 'B', partNumber: '3-1437290-8', description: 'Superseal 1.0, 26-pin', names: 'B', superseal: true,
        pins: 'Pump 2 low side|Injector E low side|Injector F low side|Injector G low side|'
          + 'Injector H low side|Injectors E and F high side|Injectors G and H high side|Pump 2 high side|'
          + 'Injector E control|Injector F control|Injector G control|Injector H control|Pump 2 control|'
          + '+12V supply|Analog out 5|Analog out 6|Analog out 7|Analog out 8|Power ground|+12V supply|'
          + 'SENT 3|SENT 4|CAN low|CAN high|+5V source|Power ground' },
    ],
  },
  {
    id: 'emtron-sl8', kind: 'ecu', maker: 'Emtron', name: 'SL8',
    note: 'Ignition outputs are logic level. Emtron\'s drawing puts digital in 7 and 8 on A32 and A33, as here; its table says A33 and A34, but gives A34 to the aux supply as well. Ask Emtron before you use them.',
    source: ['SL8 pin assignment template, April 2015', 'https://cdn.shopify.com/s/files/1/0786/6659/6669/files/sl8-ecu-pin-assignment-template.pdf'],
    plugs: [
      { label: 'A', partNumber: '', description: 'Superseal 1.0, 34-pin', names: 'A', superseal: true,
        pins: 'Injector 1|Injector 2|Injector 3|Injector 4|Injector 5|Injector 6|Injector 7|Injector 8|'
          + '+8V sensor supply|Aux 1|Aux 2|Aux 3|Aux 4|Aux 5|Aux 6|Aux 7|Aux 8|Aux 9|Aux 10|Digital in 1|'
          + 'Digital in 2|Digital in 3|Digital in 4|Digital in 5|Digital in 6|Ignition 1|Ignition 2|'
          + 'Ignition 3|Ignition 4|Ignition 5|Ignition 6|Ignition 7 / Digital in 7|'
          + 'Ignition 8 / Digital in 8|Aux 9 and 10 supply' },
      { label: 'B', partNumber: '', description: 'Superseal 1.0, 34-pin', names: 'B', superseal: true,
        pins: 'ECU supply|+5V sensor supply|EFI relay|Ignition switch|Crank index +|Crank index -|'
          + 'Sync sensor +|Sync sensor -|Shield ground|Sensor ground|Analog volt 1|Analog volt 2|'
          + 'Analog volt 3|Analog volt 4|Analog volt 5|Knock 1 +|Knock 1 -|Ground|Analog volt 6|'
          + 'Analog volt 7|Analog volt 8|Analog volt 9|Analog volt 10|Knock 2 +|Knock 2 -|Ground|CAN 1 high|'
          + 'CAN 1 low|CAN 2 high|CAN 2 low|Ethernet transmit +|Ethernet transmit -|Ethernet receive +|'
          + 'Ethernet receive -' },
    ],
  },
  {
    id: 'haltech-ic-7', kind: 'dash', maker: 'Haltech', name: 'iC-7 dash',
    note: 'Functions as Haltech\'s own harness HT-060300 uses them. Pins its guide leaves empty get a function with later firmware: choose yours when you add the module. The dash does not ground the engine.',
    source: ['HT-060300 quick start guide, page 10', 'https://cdn.shopify.com/s/files/1/0018/4257/7517/files/HT-060300_QSG_ONLINE.pdf'],
    plugs: [
      { label: '34-pin', partNumber: '', description: 'Superseal 34-pin', names: 'A', superseal: true,
        pins: 'CAN high|CAN low|+12V switched=R|Battery ground=B|+5V sensor supply (200 mA)|-|-|-|-|-|-|-|-|-|-|-|'
          + 'AVI 9 (parking light, 12 V)|AVI 1 (oil pressure)|AVI 2 (fuel pressure)|AVI 3 (coolant temp)|'
          + 'AVI 4 (fuel level)|AVI 5 (left turn, 12 V)|AVI 6 (right turn, 12 V)|AVI 7 (handbrake, to ground)|'
          + 'AVI 8 (high beam, 12 V)|-|-|-|-|Sensor ground|-|-|'
          + 'DPI 1 (vehicle speed)|Tacho in' },
    ],
    firmware: [{ name: 'Phase One', source: 'https://www.haltech.com/?p=7206929', pins: { A26: 'DPO 1', A27: 'DPO 2', A28: 'DPO 3', A29: 'DPO 4', A31: 'DPI 3', A32: 'DPI 2' } }],
  },
  {
    id: 'lilygo-t-2can', kind: 'can', maker: 'LILYGO', name: 'T-2CAN and T-2CAN FD', short: 'T-2CAN',
    note: 'ESP32-S3 with two CAN buses. Both versions have the same terminals; on the FD version only CAN A can do CAN FD. Each bus has a 120 ohm resistor that has no switch: remove it if the board is not at an end of the bus.',
    source: ['T-2CAN pin map', 'https://wiki.lilygo.cc/products/industrial-series/t-2can-fd/'],
    plugs: [
      { label: 'power', partNumber: '', description: 'Screw terminal, 2 places', names: ['12-24V', 'GND'], pins: '+12V in (12 to 24 V)|Ground' },
      { label: 'CAN A', partNumber: '', description: 'Screw terminal, 4 places', names: ['DGND', 'CANH', 'CANL', 'SGND'], pins: 'Bus reference DGND (isolated)|CAN A high|CAN A low|Bus reference SGND (isolated)' },
      { label: 'CAN B', partNumber: '', description: 'Screw terminal, 4 places', names: ['DGND', 'CANH', 'CANL', 'SGND'], pins: 'Bus reference DGND (isolated)|CAN B high|CAN B low|Bus reference SGND (isolated)' },
    ],
  },
  {
    id: 'lilygo-t-can485', kind: 'can', maker: 'LILYGO', name: 'T-CAN485',
    note: 'ESP32 with one CAN bus. The maker allows 5 to 12 V on its power terminal, and a running car makes over 14 V: use a regulator, such as a 5 V one. A 120 ohm resistor is fixed on the CAN bus. The board says CAN_A for high and CAN_B for low.',
    source: ['T-CAN485 schematic, 2026-01-23', 'https://github.com/Xinyuan-LilyGO/T-CAN485/blob/main/project/T-CAN485.pdf'],
    plugs: [
      { label: 'power', partNumber: '', description: 'Screw terminal, 2 places', names: '', pins: 'Power in + (5 to 12 V, not straight from a car)|Ground' },
      { label: 'CAN', partNumber: '', description: 'Screw terminal, 3 places', names: '', pins: 'CAN low, marked B|Ground|CAN high, marked A' },
      { label: 'RS485', partNumber: '', description: 'Screw terminal, 3 places', names: '', pins: 'RS485 A|Ground|RS485 B' },
    ],
  },
  {
    id: 'waveshare-esp32-s3-rs485-can', kind: 'can', maker: 'Waveshare', name: 'ESP32-S3-RS485-CAN',
    note: 'One isolated CAN bus. Its 120 ohm resistor is off until you fit the jumper.',
    source: ['Waveshare documentation', 'https://docs.waveshare.com/ESP32-S3-RS485-CAN'],
    plugs: [
      { label: 'power', partNumber: '', description: 'Screw terminal, 2 places', names: ['+', '-'], pins: '+12V in (7 to 36 V)|Ground' },
      { label: 'RS485', partNumber: '', description: 'Screw terminal, 2 places', names: ['A+', 'B-'], pins: 'RS485 A+|RS485 B-' },
      { label: 'CAN', partNumber: '', description: 'Screw terminal, 2 places', names: ['H', 'L'], pins: 'CAN high|CAN low' },
    ],
  },
  {
    id: 'waveshare-esp32-s3-can-2ch', kind: 'can', maker: 'Waveshare', name: 'ESP32-S3-CAN-2CH',
    note: 'Two isolated CAN buses. The 120 ohm resistor of each is off until you fit its jumper.',
    source: ['Waveshare documentation', 'https://docs.waveshare.com/ESP32-S3-CAN-2CH'],
    plugs: [
      { label: 'power', partNumber: '', description: 'Screw terminal, 2 places', names: ['+', '-'], pins: '+12V in (7 to 36 V)|Ground' },
      { label: 'CAN 1', partNumber: '', description: 'Screw terminal, 2 places', names: ['H', 'L'], pins: 'CAN 1 high|CAN 1 low' },
      { label: 'CAN 2', partNumber: '', description: 'Screw terminal, 2 places', names: ['H', 'L'], pins: 'CAN 2 high|CAN 2 low' },
    ],
  },
  {
    id: 'rejsacan-v3', kind: 'can', maker: 'RejsaCAN', name: 'v3.4 (ESP32-S3)', short: 'RejsaCAN v3',
    note: 'One CAN bus. It switches itself off when the engine stops charging, unless its jumper says otherwise. A jumper turns on its 120 ohm resistor.',
    source: ['RejsaCAN v3.4 schematic', 'https://github.com/MagnusThome/RejsaCAN-ESP32/tree/main/Schematics'],
    plugs: [
      { label: 'power', partNumber: '', description: 'Solder pads, 2 places', names: '', pins: '+12V in|Ground' },
      { label: 'CAN', partNumber: '', description: 'Solder pads, 2 places', names: '', pins: 'CAN high|CAN low' },
    ],
  },
  {
    id: 'rejsacan-v6', kind: 'can', maker: 'RejsaCAN', name: 'v6.0 (ESP32-C6, two buses)', short: 'RejsaCAN v6',
    note: 'Two CAN buses. A jumper turns on the 120 ohm resistor of each.',
    source: ['RejsaCAN v6.0 schematic', 'https://github.com/MagnusThome/RejsaCAN-ESP32/tree/main/Schematics'],
    plugs: [
      { label: 'J1', partNumber: '', description: 'Solder pads, 6 places', names: '', pins: '+12V in|Ground|CAN 1 high|CAN 1 low|CAN 0 high|CAN 0 low' },
    ],
  },
  {
    id: 'meatpi-wican-usb', kind: 'can', maker: 'MeatPi', name: 'WiCAN USB',
    note: 'Leave VIN open when USB powers it. Earlier boards have a fifth place, TR: join it to CANH to turn on the 120 ohm resistor.',
    source: ['MeatPi documentation', 'https://docs.meatpi.com/wican-usb/hardware/pinout/'],
    plugs: [
      { label: 'terminal', partNumber: '', description: 'Screw terminal, 4 places', names: ['VIN', 'GND', 'CANL', 'CANH'], pins: '+12V in (7.5 to 36 V)|Ground|CAN low|CAN high' },
    ],
  },
  {
    id: 'meatpi-wican-obd', kind: 'can', maker: 'MeatPi', name: 'WiCAN OBD',
    note: 'It plugs into an OBD-II socket, so this is the socket to wire for it.',
    source: ['MeatPi documentation', 'https://docs.meatpi.com/wican-obd/hardware/pinout/'],
    plugs: [
      { label: 'OBD socket', partNumber: '', description: 'OBD-II socket (SAE J1962), 16-pin', names: '',
        pins: '-|-|-|-|Ground|CAN high|-|-|-|-|-|-|-|CAN low|-|Battery +12V' },
    ],
  },
  {
    id: 'meatpi-wican-pro', kind: 'can', maker: 'MeatPi', name: 'WiCAN PRO',
    note: 'It plugs into an OBD-II socket, so this is the socket to wire for it.',
    source: ['MeatPi documentation', 'https://docs.meatpi.com/wican-pro/hardware/pinout/'],
    plugs: [
      { label: 'OBD socket', partNumber: '', description: 'OBD-II socket (SAE J1962), 16-pin', names: '',
        pins: 'Single-wire CAN (GM)|J1850 +|Medium speed CAN high|Ground|Ground|High speed CAN high|K line|-|-|J1850 -|'
          + 'Medium speed CAN low|CAN high (GM, pins 12 and 13)|CAN low (GM, pins 12 and 13)|High speed CAN low|L line|Battery +12V' },
    ],
  },
  {
    id: 'macchina-a0', kind: 'can', maker: 'Macchina', name: 'A0',
    note: 'It plugs into an OBD-II socket, so this is the socket to wire for it.',
    source: ['Macchina reference', 'https://docs.macchina.cc/a0-docs/detailed-reference'],
    plugs: [
      { label: 'OBD socket', partNumber: '', description: 'OBD-II socket (SAE J1962), 16-pin', names: '',
        pins: '-|-|-|Chassis ground|Ground|CAN high|-|-|-|-|-|-|-|CAN low|-|Battery +12V' },
    ],
  },
];

// The same places with the module's own pin names: A1, not 1.
const DRAWN = { Link: 'Link\'s wire-side drawing', FuelTech: 'FuelTech\'s diagram', Emtron: 'Emtron\'s drawing', Ecumaster: 'Ecumaster\'s drawing' }; // the others only name the plug
const withFace = (face, letter, maker) => face && { face: { source: DRAWN[maker] || 'Haltech\'s wire-side drawing', ...face, rows: face.rows.replace(/\d+/g, (n) => letter + n) } };

export const MODULES = LIST.map(({ plugs, ...m }) => ({
  note: '', ...m,
  connectors: plugs.map(({ names, pins, label, superseal, like, ...c }) => ({
    ...c, ...withFace(superseal ? SUPERSEAL[pins.split('|').length] : (names || like) && builtInFace(like || c.partNumber), names, m.maker), label: `${m.short || m.name} ${label}`,
    pins: pins.split('|').map((text, i) => {
      const [circuit, wire = ''] = text.split(/=(?=[A-Z/]+(?:, shielded)?$)/);
      return {
        label: Array.isArray(names) ? names[i] : NAMES[names] ? NAMES[names](i) : `${names}${i + 1}`, circuit: circuit === '-' ? '' : circuit,
        notes: circuit === '-' ? 'Not listed by the maker' : wire && `Maker's loom: ${color(wire)}`,
      };
    }),
  })),
}));

export const pinCount = (m) => m.connectors.reduce((n, c) => n + c.pins.length, 0);

// Every word has to appear in the maker, name, kind or a part number.
export function findModules(query, kind = '') {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return MODULES.filter((m) => {
    const text = [m.maker, m.name, KINDS[m.kind], m.kind, ...m.connectors.map((c) => c.partNumber)].join(' ').toLowerCase();
    return (!kind || m.kind === kind) && words.every((w) => text.includes(w));
  });
}

// What app.tbhAddConnectors() takes. The source goes in each connector's notes, so it stays with the drawing.
export const moduleJson = (m) => JSON.stringify({
  connectors: m.connectors.map((c, i) => ({
    id: `module-${i}`, label: c.label, partNumber: c.partNumber, manufacturer: '',
    description: `${m.maker} ${m.name}. ${c.description}`, gender: 'none', ...(c.face && { face: c.face }),
    notes: [`Pins from the maker: ${m.source[0]}, ${m.source[1]}`, m.note, 'Check against the maker\'s latest pinout before wiring.'].filter(Boolean).join('\n'),
    pins: c.pins.map((p, j) => ({ id: `module-${i}-${j}`, label: p.label, circuitText: p.circuit, notes: p.notes })),
  })),
  wires: [], splices: [], freeEnds: [],
  ...(m.firmware && { firmware: m.firmware.map(({ name, source, pins }) => ({ name, source, pins: Object.entries(pins).map(([label, text]) => {
    const [i, j] = m.connectors.flatMap((c, n) => c.pins.map((p, k) => [n, k, p.label])).find((p) => p[2] === label);
    return { connectorId: `module-${i}`, pinId: `module-${i}-${j}`, text };
  }) })) }),
});
