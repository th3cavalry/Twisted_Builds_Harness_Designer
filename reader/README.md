# The page reader

Reads the pictures waiting on Loomwerks with a vision model on your own machine. It only
makes outgoing requests, so nothing on your router or firewall has to be opened. If the machine is off, pages
wait for it.

These steps are for Ubuntu LTS with an NVIDIA Tesla P40. They have not been tried on that card yet.

## 1. Driver
The P40 is a Pascal card: driver branch 580 is the last that supports it. Do not pick "latest".

    sudo apt update && sudo apt install nvidia-driver-580
    sudo apt-mark hold nvidia-driver-580
    sudo reboot
    nvidia-smi          # should list the Tesla P40 with 24 GB

## 2. Ollama and a model

    curl -fsSL https://ollama.com/install.sh | sh
    sudo systemctl edit ollama.service

Put this in the editor. A page with many pins needs more room than the default:

    [Service]
    Environment="OLLAMA_CONTEXT_LENGTH=16384"

    sudo systemctl restart ollama
    ollama pull qwen3-vl:8b-instruct
    ollama ps           # after a first reading: PROCESSOR should say 100% GPU

Ollama answers only this machine unless told otherwise. Leave it that way.

## 3. The reader

    sudo mkdir -p /opt/harness-reader
    sudo cp reader.py /opt/harness-reader/
    sudo cp harness-reader.service /etc/systemd/system/
    sudo install -m 600 reader.env.example /etc/harness-reader.env

Try the model on a picture first; this needs no key:

    python3 reader.py --file some-pin-table.jpg

On the site, sign in as the moderator, open /readers, and press **Make a key**. Put the line it shows in
`/etc/harness-reader.env`, then:

    sudo nano /etc/harness-reader.env
    sudo systemctl daemon-reload
    sudo systemctl enable --now harness-reader
    journalctl -fu harness-reader

While the built-in reader is closed, only the moderator's own pages are read. Test with those, then open it.

## Comparing models
The site keeps no pictures, so use your own test pages. Put each picture in a folder with a file of the same name
ending in .json that holds the right pins (`[{"pin": "1", "circuit": "CAN high", "color": "RD"}]`):

    sudo sh -c 'set -a; . /etc/harness-reader.env; MODEL=qwen3-vl:8b-instruct python3 /opt/harness-reader/reader.py --test pages'
    sudo sh -c 'set -a; . /etc/harness-reader.env; MODEL=qwen3-vl:32b-instruct python3 /opt/harness-reader/reader.py --test pages'

It prints the share of right values, and how many of the mistakes were marked for the person to check. The 32b
model is 21 GB, a tight fit in 24 GB with a large picture: if `ollama ps` shows part of it on the CPU, it will be
slow.

## Another machine
Run the same steps there (with that machine's own driver), and make it its own key on /readers. Both can share
the line. To retire a machine, press **Cancel its key**. Any server with an OpenAI-compatible address works
(llama.cpp, LM Studio, vLLM): set MODEL_URL and MODEL.
