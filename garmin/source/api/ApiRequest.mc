import Toybox.Lang;

// One request sent by ApiClient. It keeps the token that request was sent
// with, so its answer is checked against that token and not against the
// token of a later request on the same client (#169). Communications calls
// onResponse() of this object, which hands the answer back to the client.
class ApiRequest {

    // Tells the client whether the callback it holds is still this
    // request's (a newer request or cancel() replaces it).
    var id as Number;
    // The token the request was sent with (null: sent without).
    var sentToken as String or Null;

    private var _client as ApiClient;

    function initialize(client as ApiClient, requestId as Number, token as String or Null) {
        _client = client;
        id = requestId;
        sentToken = token;
    }

    // Called by Communications when the response arrives.
    function onResponse(responseCode as Number, data as Dictionary or String or Null) as Void {
        _client.complete(self, responseCode, data);
    }
}
