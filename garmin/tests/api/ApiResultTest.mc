import Toybox.Lang;
import Toybox.Test;

(:test)
function apiResultKeepsTheCodeStatusAndObjectBody(logger as Test.Logger) as Boolean {
    var result = new ApiResult(200, {"name" => "Ana", "count" => 3});
    Test.assertEqual(result.code, 200);
    Test.assertEqual(result.status, ApiStatus.SUCCESS);
    Test.assert("Ana".equals(result.stringField("name")));
    Test.assertEqual(result.numberField("count") as Number, 3);
    return true;
}

(:test)
function apiResultDropsABodyThatIsNotAnObject(logger as Test.Logger) as Boolean {
    var result = new ApiResult(500, "Internal Server Error");
    Test.assert(result.data == null);
    Test.assert(result.stringField("error") == null);
    Test.assert(result.numberField("count") == null);
    Test.assert(new ApiResult(-104, null).data == null);
    return true;
}

(:test)
function apiResultRejectsFieldsOfTheWrongType(logger as Test.Logger) as Boolean {
    var result = new ApiResult(200, {"name" => 7, "empty" => "", "count" => "3"});
    Test.assert(result.stringField("name") == null);
    Test.assert(result.stringField("empty") == null);
    Test.assert(result.stringField("missing") == null);
    Test.assert(result.numberField("count") == null);
    return true;
}
