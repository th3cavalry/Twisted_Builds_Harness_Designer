// SPDX-License-Identifier: GPL-3.0-or-later
// Aftermarket modules, for the home page and Library > Modules. Every pin comes from the maker's own
// published pinout, linked in `source`. To add one, copy an entry: `pins` lists the names in pin order,
// split by |, with - for an empty pin and =COLOR for the maker's loom color.
export const KINDS = { ecu: 'Engine ECUs', tcu: 'Transmission controllers', power: 'Power distribution', can: 'CAN gateways' };

const COLORS = { B: 'black', BR: 'brown', G: 'green', GY: 'gray', L: 'blue', O: 'orange', P: 'pink', R: 'red', V: 'violet', W: 'white', Y: 'yellow' };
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
      { label: '34-pin', partNumber: '', description: 'Main plug, 34-pin', names: '',
        pins: 'DPO 2=V/BR|AVI 4=O/Y|IGN 1=Y/B|IGN 2=Y/R|IGN 3=Y/O|IGN 4=Y/G|-|-|+5V DC (100 mA)=O|'
          + 'Battery ground=B|Battery ground=B|+8V DC (100 mA)=O/W|12V ignition input=P|AVI 10 (TPS)=W|'
          + 'AVI 9 (MAP)=Y|AVI 2=O/B|AVI 3=O/R|DPO 1=V/B|INJ 1=L|INJ 2=L/B|INJ 3=L/BR|INJ 4=L/R|DPO 3=V/R|'
          + 'DPO 5 (fuel pump trigger)=B/Y|DPO 6 (ECR out)=B/R|ECU injector power input, required=R/L|-|-|-|'
          + '-|Stepper 1 P1 / DPO=G|Stepper 1 P2 / DPO=G/B|Stepper 1 P3 / DPO=G/BR|Stepper 1 P4 / DPO=G/R' },
      { label: '26-pin', partNumber: '', description: 'Main plug, 26-pin', names: '',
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
    id: 'autosportlabs-esp32-can-x2', kind: 'can', maker: 'Autosport Labs', name: 'ESP32-CAN-X2',
    note: 'For the first board. Rev C has one 6-pin plug: see its own entry. The maker warns that pigtail colors may not match.',
    source: ['Autosport Labs wiki', 'https://wiki.autosportlabs.com/ESP32-CAN-X2'],
    plugs: [
      { label: 'X1', partNumber: '', description: '4-pin', names: '',
        pins: '+12V in|CAN 1 high|CAN 1 low|Ground' },
      { label: 'X2', partNumber: '', description: '4-pin', names: '',
        pins: '+12V in|CAN 2 high|CAN 2 low|Ground' },
    ],
  },
  {
    id: 'autosportlabs-esp32-can-x2-revc', kind: 'can', maker: 'Autosport Labs', name: 'ESP32-CAN-X2 Rev C',
    note: 'The pin order is not the same as on the first board. The maker warns that pigtail colors may not match.',
    source: ['Rev C wiki page', 'https://wiki.autosportlabs.com/ESP32-CAN-X2/RevC'],
    plugs: [
      { label: 'plug', partNumber: '', description: 'JST-PH, 6-pin', names: '',
        pins: 'CAN 1 low|CAN 2 low|CAN 2 high|Ground|CAN 1 high|+12V in' },
    ],
  },
];

export const MODULES = LIST.map(({ plugs, ...m }) => ({
  note: '', ...m,
  connectors: plugs.map(({ names, pins, label, ...c }) => ({
    ...c, label: `${m.short || m.name} ${label}`,
    pins: pins.split('|').map((text, i) => {
      const [circuit, wire = ''] = text.split(/=(?=[A-Z/]+(?:, shielded)?$)/);
      return {
        label: NAMES[names] ? NAMES[names](i) : `${names}${i + 1}`, circuit: circuit === '-' ? '' : circuit,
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
    description: `${m.maker} ${m.name}. ${c.description}`, gender: 'none',
    notes: [`Pins from the maker: ${m.source[0]}, ${m.source[1]}`, m.note, 'Check against the maker\'s latest pinout before wiring.'].filter(Boolean).join('\n'),
    pins: c.pins.map((p, j) => ({ id: `module-${i}-${j}`, label: p.label, circuitText: p.circuit, notes: p.notes })),
  })),
  wires: [], splices: [], freeEnds: [],
});

;if (globalThis.pageFiles) pageFiles.seen["modules.js"] = "cead117";
