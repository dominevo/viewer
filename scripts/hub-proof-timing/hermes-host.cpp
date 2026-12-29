// Runs one script file on the Hermes engine and prints the string it leaves in `__result`. Used by time-verify.mjs.
#include <chrono>
#include <fstream>
#include <iostream>
#include <memory>
#include <sstream>

#include <hermes/hermes.h>
#include <jsi/jsi.h>

using namespace facebook;

int main(int argc, char **argv) {
  if (argc != 2) return 2;
  std::ifstream file(argv[1], std::ios::binary);
  std::stringstream source;
  source << file.rdbuf();
  auto runtime = facebook::hermes::makeHermesRuntime(
      ::hermes::vm::RuntimeConfig::Builder().withMicrotaskQueue(true).build());
  auto now = jsi::Function::createFromHostFunction(
      *runtime, jsi::PropNameID::forAscii(*runtime, "__now"), 0,
      [](jsi::Runtime &, const jsi::Value &, const jsi::Value *, size_t) -> jsi::Value {
        const auto since = std::chrono::steady_clock::now().time_since_epoch();
        return std::chrono::duration<double, std::milli>(since).count();
      });
  runtime->global().setProperty(*runtime, "__now", now);
  try {
    runtime->evaluateJavaScript(std::make_shared<jsi::StringBuffer>(source.str()), "verify");
    // The check is asynchronous: run what it left waiting.
    while (!runtime->drainMicrotasks()) {
    }
    std::cout << runtime->global().getProperty(*runtime, "__result").asString(*runtime).utf8(*runtime) << std::endl;
  } catch (const jsi::JSError &error) {
    std::cerr << error.what() << std::endl;
    return 1;
  }
  return 0;
}
