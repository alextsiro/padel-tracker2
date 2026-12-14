import Toybox.Lang;
import Toybox.Test;

(:test)
function apiStatusMaps2xxToSuccess(logger as Test.Logger) as Boolean {
    Test.assertEqual(ApiStatus.fromResponseCode(200), ApiStatus.SUCCESS);
    Test.assertEqual(ApiStatus.fromResponseCode(201), ApiStatus.SUCCESS);
    Test.assertEqual(ApiStatus.fromResponseCode(299), ApiStatus.SUCCESS);
    return true;
}

(:test)
function apiStatusMaps401ToUnauthorized(logger as Test.Logger) as Boolean {
    Test.assertEqual(ApiStatus.fromResponseCode(401), ApiStatus.UNAUTHORIZED);
    return true;
}

(:test)
function apiStatusMapsNegativeCodesToNoConnection(logger as Test.Logger) as Boolean {
    // -104: BLE_CONNECTION_UNAVAILABLE, -2: BLE_HOST_TIMEOUT,
    // -400: INVALID_HTTP_BODY_IN_NETWORK_RESPONSE.
    Test.assertEqual(ApiStatus.fromResponseCode(-104), ApiStatus.NO_CONNECTION);
    Test.assertEqual(ApiStatus.fromResponseCode(-2), ApiStatus.NO_CONNECTION);
    Test.assertEqual(ApiStatus.fromResponseCode(-400), ApiStatus.NO_CONNECTION);
    return true;
}

(:test)
function apiStatusMapsOtherCodesToServerError(logger as Test.Logger) as Boolean {
    Test.assertEqual(ApiStatus.fromResponseCode(0), ApiStatus.SERVER_ERROR);
    Test.assertEqual(ApiStatus.fromResponseCode(199), ApiStatus.SERVER_ERROR);
    Test.assertEqual(ApiStatus.fromResponseCode(300), ApiStatus.SERVER_ERROR);
    Test.assertEqual(ApiStatus.fromResponseCode(400), ApiStatus.SERVER_ERROR);
    Test.assertEqual(ApiStatus.fromResponseCode(403), ApiStatus.SERVER_ERROR);
    Test.assertEqual(ApiStatus.fromResponseCode(404), ApiStatus.SERVER_ERROR);
    Test.assertEqual(ApiStatus.fromResponseCode(428), ApiStatus.SERVER_ERROR);
    Test.assertEqual(ApiStatus.fromResponseCode(500), ApiStatus.SERVER_ERROR);
    return true;
}
