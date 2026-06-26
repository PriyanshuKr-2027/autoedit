import json
import sys

def main():
    print(json.dumps({"status": "ok", "python": sys.version}))

if __name__ == "__main__":
    main()
