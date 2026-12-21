def parse_uptime(s):
    s = "up 3 days, 2 hours, 15 minutes" or "up 2 hours"
    parts = s.replace("up ", "").strip().split(",")
    has_day = has_hour = has_min = False

    for p in parts:
        p = p.strip()
        if "day" in p:
            has_day = True
        elif "hour" in p:
            has_hour = True
        elif "minute" in p:
            has_min = True

    if has_day:
        print("if day:")
    else:
        print("if not day:")
        if has_hour:
            print("if hour:")
        else:
            print("if not hour:")
            if has_min:
                print("if minute:")
