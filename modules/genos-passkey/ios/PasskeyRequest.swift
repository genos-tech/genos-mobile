import AuthenticationServices
import ExpoModulesCore

/// One use of a passkey: the system shows its own sheet, the person agrees with Face ID, Touch ID
/// or the code of the phone, and the passkey signs what the server sent.
final class PasskeyRequest: NSObject, ASAuthorizationControllerDelegate,
    ASAuthorizationControllerPresentationContextProviding
{
    typealias Answer = [String: String]

    private var onEnd: ((PasskeyRequest, Answer) -> Void)?
    private var controller: ASAuthorizationController?

    init(onEnd: @escaping (PasskeyRequest, Answer) -> Void) {
        self.onEnd = onEnd
    }

    /// `allowed`: the passkeys to choose from, or none for any of this site.
    func start(site: String, challenge: Data, allowed: [Data]) {
        let provider = ASAuthorizationPlatformPublicKeyCredentialProvider(
            relyingPartyIdentifier: site)
        let request = provider.createCredentialAssertionRequest(challenge: challenge)
        // The server takes nothing less.
        request.userVerificationPreference = .required
        request.allowedCredentials = allowed.map {
            ASAuthorizationPlatformPublicKeyCredentialDescriptor(credentialID: $0)
        }
        let controller = ASAuthorizationController(authorizationRequests: [request])
        controller.delegate = self
        controller.presentationContextProvider = self
        self.controller = controller
        controller.performRequests()
    }

    /// Takes the sheet away. The answer is the same as when the person closes it.
    func close() {
        controller?.cancel()
        end(["outcome": "closed"])
    }

    private func end(_ answer: Answer) {
        let tell = onEnd
        onEnd = nil
        controller = nil
        tell?(self, answer)
    }

    func authorizationController(
        controller: ASAuthorizationController,
        didCompleteWithAuthorization authorization: ASAuthorization
    ) {
        guard
            let signed = authorization.credential
                as? ASAuthorizationPlatformPublicKeyCredentialAssertion
        else { return end(["outcome": "failed", "reason": "credential"]) }
        end([
            "outcome": "signed",
            "id": signed.credentialID.base64EncodedString(),
            "clientData": signed.rawClientDataJSON.base64EncodedString(),
            "authenticatorData": signed.rawAuthenticatorData.base64EncodedString(),
            "signature": signed.signature.base64EncodedString(),
            "userHandle": signed.userID.base64EncodedString(),
        ])
    }

    func authorizationController(
        controller: ASAuthorizationController, didCompleteWithError error: Error
    ) {
        if (error as? ASAuthorizationError)?.code == .canceled {
            return end(["outcome": "closed"])
        }
        // The number only: the text can name the site or the account.
        end(["outcome": "failed", "reason": "\((error as NSError).code)"])
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        return SceneGeometry.keyWindow() ?? ASPresentationAnchor()
    }
}
