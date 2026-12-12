"""Bridge the extractor's streaming subprocess interface to systemd."""
import socket
import sys

with socket.socket(socket.AF_UNIX) as connection:
    connection.connect("/run/notetool-omr.sock")
    connection.sendall((sys.argv[1] + "\n").encode())
    with connection.makefile("rb") as stream:
        for line in stream:
            if line.startswith(b"EXIT "):
                sys.exit(int(line.split()[1]))
            sys.stdout.buffer.write(line)
            sys.stdout.buffer.flush()
sys.exit("Scanner disconnected before completing the job.")
