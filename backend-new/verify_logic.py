import asyncio, websockets, json, time, sys

async def run():
    u = "ws://127.0.0.1:8876"
    try:
        # Step 1: Login
        async with websockets.connect(u) as aw:
            await aw.send(json.dumps({"type":"admin_login","username":"admin","password":"change_me"}))
            r_login = json.loads(await aw.recv())
            tk = r_login.get("token")
            if not tk:
                print(f"Login failed: {r_login}")
                sys.exit(1)
            
            # Step 2: Participant Setup
            async with websockets.connect(u) as pw:
                # Registration (expecting no immediate response, just side effects)
                await pw.send(json.dumps({"type":"register_client","timestamp":time.time()}))
                await pw.send(json.dumps({"type":"set_name","name":"Team Fast"}))
                
                # Step 3: Start buzzer
                await aw.send(json.dumps({"type":"enable_buzzer","token":tk}))
                
                # Step 4: Handle messages from participant ws
                challenge = None
                while True:
                    # Non-blocking-ish wait
                    try:
                        m_raw = await asyncio.wait_for(pw.recv(), timeout=1.0)
                        m = json.loads(m_raw)
                        print(f"DEBUG: Participant got {m.get('type')}")
                        if m.get("type") == "buzzer_enabled":
                            challenge = m.get("challenge")
                            break
                    except asyncio.TimeoutError:
                        break
                
                if not challenge:
                    print("FAIL: No challenge received.")
                    sys.exit(1)

                t = time.time()
                # Fast buzz
                await pw.send(json.dumps({"type":"buzz","client_received_at":t,"buzzed_at":t+0.019, "challenge": challenge}))
                r1 = json.loads(await pw.recv())
                
                # Valid buzz
                await pw.send(json.dumps({"type":"buzz","client_received_at":t,"buzzed_at":t+0.025, "challenge": challenge}))
                r2 = json.loads(await pw.recv())
                
                if r1.get("code") == "REACTION_TOO_FAST" and r2.get("type") == "buzz_accepted":
                    print("PASS: Logic verified.")
                    print(f"R1: {json.dumps(r1)}")
                    print(f"R2: {json.dumps(r2)}")
                else:
                    print(f"FAIL: Results mismatch.\nR1: {r1}\nR2: {r2}")
                    sys.exit(1)
    except Exception as e:
        print(f"ERROR: {e}")
        sys.exit(1)

asyncio.run(run())
