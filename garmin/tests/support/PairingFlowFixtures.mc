import Toybox.Lang;

// Prepared PairingFlow instances for tests.
(:test)
class PairingFlowFixtures {

    // When the code of waiting() arrived (Time.now().value(), in seconds).
    static function codeTime() as Number {
        return 1700000000;
    }

    // A flow that has received a code (valid for 600 seconds) and is polling
    // for the token.
    static function waiting() as PairingFlow {
        var flow = new PairingFlow();
        flow.start("https://padel.example.com");
        flow.onCodeResponse(new ApiResult(200, {
            "device_code" => "secret-device-code",
            "user_code" => "ABC234",
            "verification_path" => "/link",
            "expires_in" => 600,
            "interval" => 7
        }), codeTime());
        return flow;
    }
}
