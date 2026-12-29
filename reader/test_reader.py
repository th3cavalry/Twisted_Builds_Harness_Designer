# SPDX-License-Identifier: GPL-3.0-or-later
# Run with: python3 reader/test_reader.py
import reader

row = lambda pin, circuit='', color='', size='', notes='': dict(pin=pin, circuit=circuit, color=color, size=size, notes=notes)

# Spacing and case are not differences; a color is. A pin seen once is marked.
first = [row('1', 'CAN high', 'RD/WS'), row('2', 'Ground', 'BR'), row('3', 'x')]
second = [row('2', 'ground', 'BR'), row('1', 'CAN  High', 'RD/GE'), row('4', 'new')]
result = reader.compare(first, second)
assert [r.get('doubt') for r in result] == [['color'], None, ['pin'], ['pin']]
assert [r['pin'] for r in result] == ['1', '2', '3', '4']
# The same pin twice is matched one to one.
assert not any('doubt' in r for r in reader.compare([row('1', 'a'), row('1', 'a')], [row('1', 'a'), row('1', 'a')]))

# 3 filled cells expected; one color wrong, one invented pin: 2 right of 4.
assert reader.score([row('1', 'a', 'RD')], [row('1', 'a', 'BR'), row('9')]) == (2, 4)
assert reader.score([row('1', 'a')], []) == (0, 2)
print('reader tests passed')
